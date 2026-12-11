// nexus — cassino NexusGGR em carteira seamless (os jogos usam o saldo do site, como a PlayFiver).
// Jogador logado: { action: "launch", game: "<casino_catalog.id>" } → { url }.
// Admin (casino.manage): { action: "sync" } importa provedores e jogos; { action: "status" } mostra o saldo do agente.
// Sem action: callbacks da NexusGGR (user_balance e transaction). No painel deles o Site Endpoint é
// https://<ref>.supabase.co/functions/v1/nexus (eles acrescentam /gold_api sozinhos).
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, json } from "../_shared/auth.ts";

const API = "https://api.nexusggr.com";
// a NexusGGR só aceita IP cadastrado; as chamadas passam pelo proxy de IP fixo (VPS, rota /nexus)
const PROXY = (Deno.env.get("PLAYFIVER_PROXY_URL") ?? "").replace(/\/$/, "");
const PROXY_KEY = Deno.env.get("PLAYFIVER_PROXY_KEY") ?? "";
const AGENT = Deno.env.get("NEXUS_AGENT_CODE") ?? "";
const TOKEN = Deno.env.get("NEXUS_AGENT_TOKEN") ?? "";
const SECRET = Deno.env.get("NEXUS_AGENT_SECRET") ?? "";
const LOBBY = Deno.env.get("NEXUS_LOBBY_URL") ?? "https://realsports.online/cassino.html";
const url = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const nx = async (method: string, extra: Record<string, unknown> = {}) => {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (PROXY) headers["X-Proxy-Key"] = PROXY_KEY;
  const r = await fetch(PROXY ? PROXY + "/nexus" : API, {
    method: "POST", headers, body: JSON.stringify({ method, agent_code: AGENT, agent_token: TOKEN, ...extra }),
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const cat = (type: string, code: string) =>
  /live/i.test(type) || /EVOLUTION|EZUGI|LIVE/i.test(code) ? "ao_vivo" : /MN|mini|crash/i.test(type) || /SPRIBE|AVIATOR|JETX/i.test(code) ? "crash" : "slots";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// só o saldo em dinheiro: o crédito das rodadas grátis da roleta (pf_balance) vale só no jogo da PlayFiver
const balance = async (user: string) => (await sb.from("profiles").select("balance").eq("id", user).maybeSingle()).data?.balance;

async function callback(b: any) {
  const fail = (msg: string, bal?: unknown) => json({ status: 0, user_balance: Number(bal ?? 0), msg });
  if (!SECRET || b?.agent_secret !== SECRET || (AGENT && b?.agent_code !== AGENT)) return fail("INVALID_AGENT");
  const user = String(b?.user_code ?? "");
  if (b.method === "user_balance") {
    const bal = await balance(user);
    return bal === null || bal === undefined ? fail("INVALID_USER") : json({ status: 1, user_balance: Number(bal) });
  }
  if (b.method !== "transaction") return fail("UNKNOWN_METHOD");
  const g = b[b.game_type] ?? {};
  if (!g.txn_id) return fail("INVALID_TXN", await balance(user));
  const { agent_secret: _s, ...raw } = b;
  const { data, error } = await sb.rpc("pf_tx", { p: {
    user_code: user, type: "WinBet", nexus: raw,
    slot: { txn_id: "nx:" + g.txn_id, round_id: g.round_id == null ? null : "nx:" + g.round_id,
      bet: Number(g.bet_money ?? 0), win: Number(g.win_money ?? 0), game_code: String(g.game_code ?? ""), provider_code: g.provider_code },
  } });
  if (error) {
    const m = error.message;
    console.error("nexus tx", m, g.txn_id);
    return fail(/Saldo insuficiente/.test(m) ? "INSUFFICIENT_USER_FUNDS" : /não encontrado/.test(m) ? "INVALID_USER" : m, await balance(user));
  }
  return json({ status: 1, user_balance: Number(await balance(user) ?? data) });
}

async function sync() {
  const pv = await nx("provider_list");
  if (pv.data?.status !== 1) return json({ error: `NexusGGR: ${pv.data?.msg ?? pv.status}` }, 502);
  const provs: any[] = (pv.data.providers ?? []).filter((p: any) => p.code && !/^(SPORTSBOOK|LOTTERY)$/i.test(p.code));
  const { data: old } = await sb.from("casino_providers").select("id").like("id", "nx-%");
  const known = new Set((old ?? []).map((x) => x.id));
  const newProvs = provs.filter((p) => !known.has(`nx-${p.code}`));
  if (newProvs.length) {
    const { error } = await sb.from("casino_providers").insert(newProvs.map((p) => ({
      id: `nx-${p.code}`, name: p.name || p.code, kind: "agregador", active: p.status === 1 && cat(p.type, p.code) !== "ao_vivo" })));
    if (error) return json({ error: error.message }, 500);
  }
  const rows: any[] = [], errs: string[] = [];
  for (const p of provs) {
    await sleep(1100); // game_list: 1 chamada por segundo
    const gl = await nx("game_list", { provider_code: p.code });
    if (gl.data?.status !== 1) { errs.push(`${p.code}: ${gl.data?.msg ?? gl.status}`); continue; }
    for (const g of gl.data.games ?? []) {
      if (!g.game_code) continue;
      rows.push({
        id: `nx:nx-${p.code}:${g.game_code}`.slice(0, 200), provider: `nx-${p.code}`,
        name: typeof g.game_name === "string" ? g.game_name : g.game_name?.en ?? String(g.game_code),
        category: cat(p.type, p.code), pf_provider: p.code, pf_code: String(g.game_code), pf_original: false,
        image: g.banners?.portrait ?? g.banner ?? null, sort: 5000 + rows.length, max_stake: 100000, active: g.status === 1, pf_free: false,
      });
    }
  }
  const uniq = [...new Map(rows.map((r) => [r.id, r])).values()];
  const { data: ex } = await sb.from("casino_catalog").select("id").like("id", "nx:%").range(0, 49999);
  const have = new Set((ex ?? []).map((x) => x.id));
  // jogo já importado mantém o liga/desliga do admin (lote separado: num lote misto o PostgREST mandaria active = null)
  const fresh = uniq.filter((r) => !have.has(r.id)), kept = uniq.filter((r) => have.has(r.id)).map(({ active: _a, ...x }) => x);
  for (const list of [fresh, kept]) for (let i = 0; i < list.length; i += 1000) {
    const { error } = await sb.from("casino_catalog").upsert(list.slice(i, i + 1000), { onConflict: "id" });
    if (error) return json({ error: error.message }, 500);
  }
  return json({ providers: provs.length, games: uniq.length, new: uniq.filter((r) => !have.has(r.id)).length, errors: errs });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));
  if (!body?.action) return await callback(body);

  const userSb = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userSb.auth.getUser();
  if (!user) return json({ error: "Faça login para jogar" }, 401);
  if (!AGENT || !TOKEN || !SECRET) return json({ error: "Cassino em configuração" }, 503);

  if (body.action === "sync" || body.action === "status") {
    const { data: ok } = await userSb.rpc("has_perm", { p_perm: "casino.manage" });
    if (!ok) return json({ error: "Sem permissão" }, 403);
    return body.action === "sync" ? await sync() : json((await nx("money_info")).data);
  }
  if (body.action !== "launch") return json({ error: "Ação inválida" }, 400);

  const { data: g } = await sb.from("casino_catalog").select("id,name,active,pf_code,pf_provider,provider").eq("id", String(body.game ?? "")).maybeSingle();
  const [{ data: p }, { data: s }] = await Promise.all([
    sb.from("casino_providers").select("active").eq("id", g?.provider ?? "").maybeSingle(),
    sb.from("settings").select("value").eq("key", "casino_enabled").maybeSingle(),
  ]);
  if (!g?.pf_code || !g.id.startsWith("nx:") || !g.active || !p?.active || !["true", '"true"', true].includes(s?.value ?? "true"))
    return json({ error: "Este jogo está temporariamente indisponível" }, 409);

  const r = await nx("game_launch", { user_code: user.id, provider_code: g.pf_provider, game_code: g.pf_code, lang: "pt", lobby_url: LOBBY });
  if (r.data?.status !== 1 || !r.data?.launch_url) {
    console.error("game_launch", r.status, JSON.stringify(r.data).slice(0, 300));
    return json({ error: "Não foi possível abrir o jogo agora. Tente novamente.", detail: r.data?.msg ?? r.status }, 502);
  }
  return json({ url: r.data.launch_url, name: g.name, free: 0, free_fallback: 0 });
});
