// Adaptadores de gateway PIX. Para trocar de gateway: implemente PaymentProvider, registre em PROVIDERS
// e defina o secret PAYMENT_PROVIDER com o nome do adaptador (padrão: mercadopago).

export type Charge = { id: string; qr_code: string; qr_base64: string | null; ticket_url: string | null; expires_at: string };
export type PaymentInfo = {
  id: string; status: "approved" | "pending" | "failed" | "refunded"; amount: number; reference: string | null;
  detail: string; charge: Omit<Charge, "id" | "expires_at"> | null;
};
export type CreatePix = { reference: string; amount: number; description: string; email: string; name?: string | null; cpf?: string | null; expiresAt: Date; notifyUrl: string };

export interface PaymentProvider {
  name: string;
  createPix(p: CreatePix): Promise<Charge>;
  getPayment(id: string): Promise<PaymentInfo>;
  // Valida a notificação e devolve o id do pagamento (ou null se não for de pagamento).
  webhookPaymentId(req: Request, url: URL, body: Record<string, unknown> | null): Promise<string | null>;
}

// ---------- Mercado Pago (API de pagamentos v1) ----------
type MpPayment = {
  id: number; status: string; status_detail?: string; transaction_amount: number; external_reference?: string | null;
  date_of_expiration?: string | null;
  point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string; ticket_url?: string } };
};

const brIso = (d: Date) => new Date(d.getTime() - 3 * 3600_000).toISOString().replace("Z", "-03:00");

async function hmacHex(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// nome e CPF do pagador entram no antifraude do Mercado Pago (sem eles, mais PIX "rejected_high_risk")
function payer(c: CreatePix) {
  const [first, ...rest] = String(c.name ?? "").trim().split(/\s+/).filter(Boolean);
  const cpf = String(c.cpf ?? "").replace(/\D/g, "");
  return {
    email: c.email,
    ...(first ? { first_name: first, last_name: rest.join(" ") || first } : {}),
    ...(cpf.length === 11 ? { identification: { type: "CPF", number: cpf } } : {}),
  };
}

function mercadoPago(token: string, webhookSecret?: string): PaymentProvider {
  const API = "https://api.mercadopago.com/v1/payments";
  const call = async (url: string, init: RequestInit = {}): Promise<MpPayment> => {
    const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${body?.message ?? "erro"}`);
    return body;
  };
  const charge = (p: MpPayment) => {
    const t = p.point_of_interaction?.transaction_data;
    return t?.qr_code ? { qr_code: t.qr_code, qr_base64: t.qr_code_base64 ?? null, ticket_url: t.ticket_url ?? null } : null;
  };
  return {
    name: "mercadopago",
    async createPix(c) {
      const p = await call(API, {
        method: "POST",
        headers: { "X-Idempotency-Key": `rs-deposit-${c.reference}` },
        body: JSON.stringify({
          transaction_amount: c.amount, description: c.description, payment_method_id: "pix",
          payer: payer(c), external_reference: c.reference, notification_url: c.notifyUrl,
          date_of_expiration: brIso(c.expiresAt),
        }),
      });
      const ch = charge(p);
      if (!ch) throw new Error("Mercado Pago não devolveu o código PIX");
      return { id: String(p.id), ...ch, expires_at: p.date_of_expiration ?? c.expiresAt.toISOString() };
    },
    async getPayment(id) {
      const p = await call(`${API}/${encodeURIComponent(id)}`);
      const s = p.status;
      return {
        id: String(p.id), amount: Number(p.transaction_amount), reference: p.external_reference ?? null,
        status: s === "approved" ? "approved" : ["refunded", "charged_back"].includes(s) ? "refunded"
          : ["rejected", "cancelled"].includes(s) ? "failed" : "pending",
        detail: `${s}${p.status_detail ? "/" + p.status_detail : ""}`, charge: charge(p),
      };
    },
    async webhookPaymentId(req, url, body) {
      const data = body?.data as { id?: string | number } | undefined;
      const type = url.searchParams.get("type") ?? url.searchParams.get("topic") ?? (body?.type as string | undefined);
      const id = url.searchParams.get("data.id") ?? (data?.id != null ? String(data.id) : null) ?? url.searchParams.get("id");
      if (type !== "payment" || !id || !/^\d+$/.test(id)) return null;
      // Se o segredo de webhook estiver salvo e a notificação vier assinada, confere a assinatura.
      // De qualquer forma o pagamento é sempre consultado na API antes de creditar.
      const sig = req.headers.get("x-signature");
      if (webhookSecret && sig) {
        const parts = Object.fromEntries(sig.split(",").map((kv) => kv.trim().split("=", 2)));
        const manifest = `id:${id};request-id:${req.headers.get("x-request-id") ?? ""};ts:${parts.ts};`;
        if (!parts.v1 || (await hmacHex(webhookSecret, manifest)) !== parts.v1) throw new Error("assinatura inválida");
      }
      return id;
    },
  };
}

// ---------- Efí (API Pix do Bacen, exige certificado mTLS) ----------
// Secrets: EFI_CLIENT_ID, EFI_CLIENT_SECRET, EFI_CERT e EFI_KEY (PEM do .p12 de Produção), EFI_PIX_KEY
// e, opcional, EFI_WEBHOOK_TOKEN (vai na URL do webhook cadastrado na Efí).
// Troca de conta: os secrets EFI_OLD_CLIENT_ID/SECRET/CERT/KEY da conta anterior continuam conferindo as cobranças criadas nela.
type EfiCob = {
  txid: string; status: string; pixCopiaECola?: string; loc?: { id: number };
  calendario: { criacao: string; expiracao: number }; valor: { original: string };
  pix?: { valor: string; devolucoes?: { status: string }[] }[];
};

function efiApi(prefix = "EFI_") {
  const env = (k: string) => { const v = Deno.env.get(prefix + k); if (!v) throw new Error(`Efí não configurada (secret ${prefix + k})`); return v; };
  const client = Deno.createHttpClient({ cert: env("CERT"), key: env("KEY") });
  const basic = btoa(`${env("CLIENT_ID")}:${env("CLIENT_SECRET")}`);
  let token = "", until = 0;
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    if (Date.now() > until) {
      const r = await fetch("https://pix.api.efipay.com.br/oauth/token", {
        method: "POST", client, headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/json" },
        body: JSON.stringify({ grant_type: "client_credentials" }),
      } as RequestInit);
      const b = await r.json().catch(() => ({}));
      if (!b.access_token) throw new Error(`Efí ${r.status}: login recusado`);
      token = b.access_token; until = Date.now() + (Number(b.expires_in) - 120) * 1000;
    }
    const r = await fetch(`https://pix.api.efipay.com.br${path}`, {
      ...init, client, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
    } as RequestInit);
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Efí ${r.status}: ${b?.mensagem ?? b?.nome ?? "erro"}`);
    return b as T;
  };
  return { call, pixKey: prefix === "EFI_" ? env("PIX_KEY") : "" };
}

const efiTxid = (ref: string) => {
  const head = `rsdep${ref.replace(/\D/g, "")}x`;
  return head + crypto.randomUUID().replace(/-/g, "").slice(0, 32 - head.length);
};

function efi(): PaymentProvider {
  const { call, pixKey } = efiApi();
  let old: ReturnType<typeof efiApi> | null = null;
  try { if (Deno.env.get("EFI_OLD_CLIENT_ID")) old = efiApi("EFI_OLD_"); } catch { /* conta anterior mal configurada: só a nova */ }
  const getCob = async (id: string): Promise<[EfiCob, typeof call]> => {
    try { return [await call<EfiCob>(`/v2/cob/${encodeURIComponent(id)}`), call]; }
    catch (e) {
      if (!old || !/Nenhuma cobrança encontrada/.test((e as Error).message)) throw e;
      return [await old.call<EfiCob>(`/v2/cob/${encodeURIComponent(id)}`), old.call];
    }
  };
  const qr = async (c: EfiCob, api = call) => {
    if (!c.pixCopiaECola) return null;
    const img = c.loc ? await api<{ imagemQrcode?: string }>(`/v2/loc/${c.loc.id}/qrcode`).catch(() => null) : null;
    return { qr_code: c.pixCopiaECola, qr_base64: img?.imagemQrcode?.replace(/^data:image\/\w+;base64,/, "") ?? null, ticket_url: null };
  };
  return {
    name: "efi",
    async createPix(c) {
      const cpf = String(c.cpf ?? "").replace(/\D/g, "");
      const nome = String(c.name ?? "").trim().slice(0, 200);
      const cob = await call<EfiCob>(`/v2/cob/${efiTxid(c.reference)}`, {
        method: "PUT",
        body: JSON.stringify({
          calendario: { expiracao: Math.max(60, Math.round((c.expiresAt.getTime() - Date.now()) / 1000)) },
          ...(cpf.length === 11 && nome ? { devedor: { cpf, nome } } : {}),
          valor: { original: c.amount.toFixed(2) }, chave: pixKey, solicitacaoPagador: c.description.slice(0, 140),
        }),
      });
      const ch = await qr(cob);
      if (!ch) throw new Error("Efí não devolveu o código PIX");
      return { id: cob.txid, ...ch, expires_at: c.expiresAt.toISOString() };
    },
    async getPayment(id) {
      const [c, api] = await getCob(id);
      const paid = (c.pix ?? []).reduce((s, p) => s + Number(p.valor), 0);
      const refunded = (c.pix ?? []).some((p) => p.devolucoes?.some((d) => d.status === "DEVOLVIDO"));
      const expired = new Date(c.calendario.criacao).getTime() + c.calendario.expiracao * 1000 < Date.now();
      const status = c.status === "CONCLUIDA" ? (refunded ? "refunded" : "approved")
        : c.status.startsWith("REMOVIDA") || expired ? "failed" : "pending";
      return {
        id: c.txid, amount: paid || Number(c.valor.original), reference: c.txid.match(/^rsdep(\d+)x/)?.[1] ?? null,
        status, detail: `${c.status}${status === "failed" && c.status === "ATIVA" ? "/expirada" : ""}`,
        charge: status === "pending" ? await qr(c, api) : null,
      };
    },
    async webhookPaymentId(_req, url, body) {
      const want = Deno.env.get("EFI_WEBHOOK_TOKEN");
      if (want && url.searchParams.get("efi") !== want) return null;
      const pix = (body?.pix as { txid?: string }[] | undefined) ?? [];
      return pix.map((p) => p.txid).find((t) => !!t && /^rsdep\d+x\w+$/.test(t)) ?? null;
    },
  };
}

const PROVIDERS: Record<string, () => PaymentProvider> = {
  mercadopago: () => {
    const t = Deno.env.get("MP_ACCESS_TOKEN");
    if (!t) throw new Error("Gateway PIX não configurado (secret MP_ACCESS_TOKEN)");
    return mercadoPago(t, Deno.env.get("MP_WEBHOOK_SECRET") ?? undefined);
  },
  efi,
};

export function paymentProvider(): PaymentProvider {
  const name = Deno.env.get("PAYMENT_PROVIDER") ?? "mercadopago";
  const make = PROVIDERS[name];
  if (!make) throw new Error(`Gateway PIX desconhecido: ${name}`);
  return make();
}

// Todos os gateways com credenciais salvas: o webhook e a conciliação continuam valendo para os PIX
// gerados antes de trocar PAYMENT_PROVIDER.
export function paymentProviders(): PaymentProvider[] {
  return Object.values(PROVIDERS).flatMap((make) => { try { return [make()]; } catch { return []; } });
}

// ---------- Envio de PIX (saque automático) ----------
// Para ligar: implemente PayoutProvider, registre em PAYOUTS e defina o secret PAYOUT_PROVIDER com o nome.
// Sem PAYOUT_PROVIDER, os saques automáticos ficam na fila até um gateway ser configurado.
export type SendPix = { reference: string; amount: number; key: string; keyType: string; description: string };
export type PayoutResult = { id: string | null; ok: boolean; detail: string };
export interface PayoutProvider {
  name: string;
  sendPix(p: SendPix): Promise<PayoutResult>;
}

const PAYOUTS: Record<string, () => PayoutProvider> = {
  efi: () => {
    const { call, pixKey } = efiApi();
    const chave = (k: string, t: string) => {
      const d = k.replace(/\D/g, "");
      if (t === "cpf" || t === "cnpj") return d;
      if (t === "telefone") return `+${d.length <= 11 ? "55" : ""}${d}`;
      return t === "email" ? k.trim().toLowerCase() : k.trim();
    };
    return {
      name: "efi",
      async sendPix(p) {
        const idEnvio = p.reference.replace(/[^a-zA-Z0-9]/g, "").slice(0, 35);
        type Envio = { e2eId?: string; status: string };
        let r: Envio;
        try {
          r = await call<Envio>(`/v2/gn/pix/${idEnvio}`, {
            method: "PUT",
            body: JSON.stringify({ valor: p.amount.toFixed(2), pagador: { chave: pixKey, infoPagador: p.description.slice(0, 140) },
              favorecido: { chave: chave(p.key, p.keyType) } }),
          });
        } catch (e) { return { id: null, ok: false, detail: (e as Error).message }; }
        // o envio é assíncrono: espera alguns segundos pelo resultado final
        for (let i = 0; i < 5 && r.status === "EM_PROCESSAMENTO"; i++) {
          await new Promise((ok) => setTimeout(ok, 2000));
          r = await call<Envio>(`/v2/gn/pix/enviados/id-envio/${idEnvio}`).catch(() => r);
        }
        const ok = r.status !== "NAO_REALIZADO" && r.status !== "DEVOLVIDO";
        return { id: r.e2eId ?? idEnvio, ok, detail: r.status };
      },
    };
  },
};

export function payoutProvider(): PayoutProvider | null {
  const name = Deno.env.get("PAYOUT_PROVIDER");
  if (!name) return null;
  const make = PAYOUTS[name];
  if (!make) throw new Error(`Gateway de saque desconhecido: ${name}`);
  return make();
}
