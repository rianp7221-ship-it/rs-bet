// fivergames — cassino FiverGames em carteira única (os jogos usam o saldo do site).
// Jogador logado: { action: "launch", game: "<casino_catalog.id>" } → { url }.
// Admin (casino.manage): { action: "sync" } importa provedores e jogos; { action: "status" } mostra o saldo do agente.
// Sem action: webhook da FiverGames, cadastrado como https://<ref>.supabase.co/functions/v1/fivergames?k=<FIVERGAMES_WEBHOOK_KEY>.
// Aceita o formato seamless (method user_balance / transaction) e o formato PlayFiver (type WinBet / Refund).
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, json } from "../_shared/auth.ts";

const API = "https://api.fivergames.com";
// a FiverGames só aceita IP cadastrado; as chamadas passam pelo proxy de IP fixo (VPS, rota /fivergames)
const PROXY = (Deno.env.get("PLAYFIVER_PROXY_URL") ?? "").replace(/\/$/, "");
const PROXY_KEY = Deno.env.get("PLAYFIVER_PROXY_KEY") ?? "";
const AGENT = Deno.env.get("FIVERGAMES_AGENT_CODE") ?? "";
const TOKEN = Deno.env.get("FIVERGAMES_AGENT_TOKEN") ?? "";
const SECRET = Deno.env.get("FIVERGAMES_AGENT_SECRET") ?? "";
const HOOK_KEY = Deno.env.get("FIVERGAMES_WEBHOOK_KEY") ?? "";
const url = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const fg = async (method: string, extra: Record<string, unknown> = {}) => {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (PROXY) headers["X-Proxy-Key"] = PROXY_KEY;
  const r = await fetch(PROXY ? PROXY + "/fivergames" : API, {
    method: "POST", headers, body: JSON.stringify({ method, agent_code: AGENT, agent_token: TOKEN, ...extra }),
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const cat = (code: string) => /EZUGI|EVOLUTION|LIVE/i.test(code) ? "ao_vivo" : /SPRIBE|AVIATOR|JETX|CRASH/i.test(code) ? "crash" : "slots";

// só o saldo em dinheiro: o crédito das rodadas grátis da roleta (pf_balance) vale só no jogo da PlayFiver
const balance = async (user: string) => (await sb.from("profiles").select("balance").eq("id", user).maybeSingle()).data?.balance;
const ok = (bal: unknown) => json({ status: 1, msg: "SUCCESS", user_balance: Number(bal), balance: Number(bal) });
const fail = (msg: string, bal: unknown, code = 200) => json({ status: 0, msg, user_balance: Number(bal ?? 0), balance: Number(bal ?? 0) }, code);

async function webhook(req: Request, b: any) {
  const k = new URL(req.url).searchParams.get("k") ?? req.headers.get("x-webhook-key") ?? "";
  if (!((HOOK_KEY && k === HOOK_KEY) || (SECRET && b?.agent_secret === SECRET))) return fail("INVALID_AGENT", 0, 401);
  const { agent_secret: _s, agent_token: _t, ...raw } = b ?? {};
  console.log("fg webhook", JSON.stringify(raw).slice(0, 1500));
  const user = String(b?.user_code ?? b?.userCode ?? "");
  const g = b?.slot ?? (b?.game_type ? b[b.game_type] : null) ?? (b?.txn_id ? b : null);
  const isTx = b?.method === "transaction" || b?.type === "WinBet" || b?.type === "Refund" || (g && g.txn_id && b?.method !== "user_balance");
  if (!isTx) {
    const bal = await balance(user);
    return bal === null || bal === undefined ? fail("INVALID_USER", 0) : ok(bal);
  }
  if (!g?.txn_id) return fail("INVALID_TXN", await balance(user));
  const bet = Number(g.bet ?? g.bet_money ?? 0), win = Number(g.win ?? g.win_money ?? 0);
  const { error } = await sb.rpc("pf_tx", { p: {
    user_code: user, type: b?.type === "Refund" ? "Refund" : "WinBet", fivergames: raw,
    slot: { txn_id: "fg:" + g.txn_id, round_id: g.round_id == null ? null : "fg:" + g.round_id,
      bet, win, game_code: String(g.game_code ?? ""), provider_code: g.provider_code ?? g.provider },
  } });
  if (error) {
    const m = error.message;
    console.error("fg tx", m, g.txn_id);
    return fail(/Saldo insuficiente/.test(m) ? "INSUFFICIENT_USER_FUNDS" : /não encontrado/.test(m) ? "INVALID_USER" : m, await balance(user));
  }
  return ok(await balance(user));
}

async function sync() {
  const pv = await fg("provider_list");
  if (pv.data?.status !== 1) return json({ error: `FiverGames: ${pv.data?.message ?? pv.data?.msg ?? pv.status}` }, 502);
  const provs: any[] = (pv.data.providers ?? []).filter((p: any) => p.code);
  const { data: old } = await sb.from("casino_providers").select("id").like("id", "fg-%");
  const known = new Set((old ?? []).map((x) => x.id));
  const newProvs = provs.filter((p) => !known.has(`fg-${p.code}`));
  if (newProvs.length) {
    const { error } = await sb.from("casino_providers").insert(newProvs.map((p) => ({
      id: `fg-${p.code}`, name: p.name || p.code, kind: "agregador", active: p.status === 1 && cat(p.code) !== "ao_vivo" })));
    if (error) return json({ error: error.message }, 500);
  }
  const rows: any[] = [], errs: string[] = [];
  for (const p of provs) {
    await new Promise((r) => setTimeout(r, 300));
    const gl = await fg("game_list", { provider_code: p.code });
    if (gl.data?.status !== 1) { errs.push(`${p.code}: ${gl.data?.msg ?? gl.status}`); continue; }
    for (const g of gl.data.games ?? []) {
      if (!g.game_code) continue;
      rows.push({
        id: `fg:fg-${p.code}:${g.game_code}`.slice(0, 200), provider: `fg-${p.code}`, name: String(g.game_name ?? g.game_code),
        category: cat(p.code), pf_provider: p.code, pf_code: String(g.game_code), pf_original: false,
        image: g.banner ?? g.image ?? null, sort: 6000 + rows.length, max_stake: 100000, active: g.status !== 0 && g.status !== false, pf_free: false,
      });
    }
  }
  const uniq = [...new Map(rows.map((r) => [r.id, r])).values()];
  const { data: ex } = await sb.from("casino_catalog").select("id").like("id", "fg:%").range(0, 49999);
  const have = new Set((ex ?? []).map((x) => x.id));
  // jogo já importado mantém o liga/desliga do admin (lote separado: num lote misto o PostgREST mandaria active = null)
  const fresh = uniq.filter((r) => !have.has(r.id)), kept = uniq.filter((r) => have.has(r.id)).map(({ active: _a, ...x }) => x);
  for (const list of [fresh, kept]) for (let i = 0; i < list.length; i += 1000) {
    const { error } = await sb.from("casino_catalog").upsert(list.slice(i, i + 1000), { onConflict: "id" });
    if (error) return json({ error: error.message }, 500);
  }
  return json({ providers: provs.length, games: uniq.length, new: fresh.length, errors: errs });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));
  if (!body?.action) return await webhook(req, body);

  const userSb = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userSb.auth.getUser();
  if (!user) return json({ error: "Faça login para jogar" }, 401);
  if (!AGENT || !TOKEN) return json({ error: "Cassino em configuração" }, 503);

  if (body.action === "sync" || body.action === "status") {
    const { data: perm } = await userSb.rpc("has_perm", { p_perm: "casino.manage" });
    if (!perm) return json({ error: "Sem permissão" }, 403);
    return body.action === "sync" ? await sync() : json((await fg("money_info")).data);
  }
  if (body.action !== "launch") return json({ error: "Ação inválida" }, 400);

  const { data: g } = await sb.from("casino_catalog").select("id,name,active,pf_code,pf_provider,provider").eq("id", String(body.game ?? "")).maybeSingle();
  const [{ data: p }, { data: s }] = await Promise.all([
    sb.from("casino_providers").select("active").eq("id", g?.provider ?? "").maybeSingle(),
    sb.from("settings").select("value").eq("key", "casino_enabled").maybeSingle(),
  ]);
  if (!g?.pf_code || !g.id.startsWith("fg:") || !g.active || !p?.active || !["true", '"true"', true].includes(s?.value ?? "true"))
    return json({ error: "Este jogo está temporariamente indisponível" }, 409);

  // carteira seamless: o saldo vem do webhook, então não transfere saldo do agente no lançamento (balance 0)
  const launch = () => fg("game_launch", { user_code: user.id, provider_code: g.pf_provider, game_code: g.pf_code, balance: 0, currency: "BRL", language: "pt" });
  let r = await launch();
  if (r.data?.msg === "INVALID_USER") {
    await fg("user_create", { user_code: user.id, balance: 0, currency: "BRL" });
    r = await launch();
  }
  if (r.data?.status !== 1 || !r.data?.launch_url) {
    console.error("game_launch", r.status, JSON.stringify(r.data).slice(0, 300));
    return json({ error: "Não foi possível abrir o jogo agora. Tente novamente.", detail: r.data?.msg ?? r.status }, 502);
  }
  return json({ url: r.data.launch_url, name: g.name, free: 0, free_fallback: 0 });
});
