// sync-odds — jogos, odds, placares e resultados da API configurada (_shared/providers.ts)
// Secrets: ODDS_PROVIDER (theoddsapi | apifootball | betsapi), ODDS_API_KEY / API_FOOTBALL_KEY / BETSAPI_TOKEN, ODDS_SPORTS (opcional), CRON_SECRET (cron).
// Body: { mode: "full" } (padrão: todos os esportes), { mode: "live" } (só esportes com jogo em andamento)
// ou { mode: "basket" } / { mode: "basket_live" } (basquete pela 365Scores com odds da Bet365, ver runBasket e runBasketLive).
// No full com muitas ligas, a função chama a si mesma com { mode: "full", leagues: [...] } em grupos (limite de CPU por execução).
import { adminClient, cors, json } from "../_shared/auth.ts";
import { afName, getProvider, type Markets } from "../_shared/providers.ts";
import { BK_EXT, bkDone, bkLeague, bkLeagueLogo, bkLines, bkList, bkScore, bkTeamLogo, bkVoid, type List365 } from "../_shared/basket.ts";
import { adjustMarkets, adjustOdds, capMarkets, capOdds, overCap, shiftOdds, type Adjust } from "../_shared/adjust.ts";
import { espnStats } from "../_shared/espn.ts";
import { coverage365, listed365, type MatchRef, result365, stats365, teamForm365, teams365, type TeamForm } from "../_shared/stats365.ts";

type Odds = { home: number | null; draw?: number | null; away: number | null };
// margem da casa: tira a margem do mercado (probabilidade justa) e aplica a margem configurada
function applyMargin(o: Odds, marginPct: number): Odds {
  if (!(marginPct > 0)) return o;
  const prices = [o.home, o.draw, o.away].filter((x): x is number => !!x && x > 1);
  const book = prices.reduce((a, x) => a + 1 / x, 0);
  const adj = (x?: number | null) => (x && x > 1 ? Math.max(1.01, Math.floor((x * book / (1 + marginPct / 100)) * 100) / 100) : x ?? null);
  return { home: adj(o.home), draw: adj(o.draw), away: adj(o.away) };
}

// mesma margem nos mercados extras; na Chance Dupla cada resultado cobre 2 de 3, então a soma justa das probabilidades é 2
// grava escanteios, cartões e chutes finais antes de liquidar (c1x2/coNN/kNN/s1x2/sNNN/t1x2/tNNN); sem o dado as seleções são anuladas.
// Vale o 365Scores; o que faltar lá vem da API-Football. Devolve false se faltou algum grupo de estatística.
type FeedStats = { home: number; away: number; cards: { home: number; away: number }; shots: { home: number; away: number }; sot: { home: number; away: number } };
type R365 = Awaited<ReturnType<typeof stats365>> | null;
// deno-lint-ignore no-explicit-any
async function saveStats(sb: any, feed: { corners?: (id: string) => Promise<FeedStats | null> }, m: Started, fixture: string): Promise<{ ok: boolean; r: R365 }> {
  // 365Scores (Opta) primeiro: é o que os clientes conferem; a API-Football às vezes conta menos (Remo x Chapecoense: 17 x 18 chutes)
  const r = await stats365(m).catch(() => null);
  let { corners, cards, shots, sot } = r?.stats ?? { corners: null, cards: null, shots: null, sot: null };
  if (!(corners && cards && shots && sot) && feed.corners) {
    const c = await feed.corners(fixture).catch(() => null);
    if (c) { corners ??= { home: c.home, away: c.away }; cards ??= c.cards; shots ??= c.shots; sot ??= c.sot; }
  }
  // sem as finais: apaga as parciais do ao vivo, para nada ser liquidado com número velho
  await sb.from("matches").update({ ...(r ? { ext365_id: r.id } : {}), corners_home: corners?.home ?? null, corners_away: corners?.away ?? null,
    cards_home: cards?.home ?? null, cards_away: cards?.away ?? null, shots_home: shots?.home ?? null, shots_away: shots?.away ?? null,
    sot_home: sot?.home ?? null, sot_away: sot?.away ?? null, fouls_home: r?.stats.fouls?.home ?? null, fouls_away: r?.stats.fouls?.away ?? null,
    throwins_home: r?.stats.throwins?.home ?? null, throwins_away: r?.stats.throwins?.away ?? null }).eq("id", m.id);
  // faltas/laterais só no 365Scores: falta o dado e há aposta nelas => espera também
  const ft = !!(r?.stats.fouls && r?.stats.throwins) || !(await sb.from("bet_selections").select("id").eq("match_id", m.id).eq("status", "pending")
    .or("market.like.fo%,market.like.th%").limit(1)).data?.length;
  return { ok: !!(corners && cards && shots && sot) && ft, r };
}
// ao vivo: escanteios/cartões/chutes parciais só para o acompanhamento das pernas do Criar Aposta (indicativo; a liquidação usa os finais).
// Só jogos com Criar Aposta pendente que tenha perna de estatística. 365Scores (grátis) ~1x por minuto;
// API-Football (gasta cota) só se o 365Scores não tiver o jogo, ~1x a cada 5 min. A rodada ao vivo roda a cada 10 s.
const LIVE_STATS_365 = 6, LIVE_STATS_API = 30;
// deno-lint-ignore no-explicit-any
async function bbStatMatches(sb: any, ids: number[]): Promise<Set<number>> {
  // também Faltas/Laterais: o cashout delas ao vivo depende desses números
  const { data } = await sb.from("bet_selections").select("match_id, market, pick").in("match_id", ids).eq("status", "pending")
    .or("market.eq.bb,market.like.fo%,market.like.th%");
  return new Set(((data ?? []) as { match_id: number; market: string; pick: string }[])
    .filter((s) => s.market !== "bb" || s.pick.split("|").some((l) => STAT_RE.test(l.split(":")[0]))).map((s) => s.match_id));
}
// deno-lint-ignore no-explicit-any
async function liveStats(sb: any, feed: { corners?: (id: string) => Promise<FeedStats | null> }, m: Started, fixture: string, slot: number): Promise<void> {
  const r = await stats365(m, true).catch(() => null);
  const st = r?.stats;
  const patch: Record<string, unknown> = {};
  if (r && r.id !== m.ext365_id) patch.ext365_id = r.id;
  if (st?.corners) { patch.corners_home = st.corners.home; patch.corners_away = st.corners.away; }
  if (st?.cards) { patch.cards_home = st.cards.home; patch.cards_away = st.cards.away; }
  if (st?.shots) { patch.shots_home = st.shots.home; patch.shots_away = st.shots.away; }
  if (st?.sot) { patch.sot_home = st.sot.home; patch.sot_away = st.sot.away; }
  if (st?.fouls && st?.throwins) {
    Object.assign(patch, { fouls_home: st.fouls.home, fouls_away: st.fouls.away, throwins_home: st.throwins.home, throwins_away: st.throwins.away,
      stats365_at: new Date().toISOString() });
  }
  if (!st?.corners && feed.corners && slot % LIVE_STATS_API === 0) {
    const c = await feed.corners(fixture).catch(() => null);
    if (c) Object.assign(patch, { corners_home: c.home, corners_away: c.away, cards_home: c.cards.home, cards_away: c.cards.away,
      shots_home: c.shots.home, shots_away: c.shots.away, sot_home: c.sot.home, sot_away: c.sot.away });
  }
  if (Object.keys(patch).length) await sb.from("matches").update(patch).eq("id", m.id);
}
// mercados liquidados por escanteios, cartões ou chutes (também como perna do Criar Aposta)
const STAT_RE = /^(c1x2|co\d+|k\d+|s(\d+|1x2)|t(\d+|1x2)|(ch|ca|kh|ka|sh|sa|fo|th)\d+)$/;
// sem estatística e com aposta pendente que depende dela: espera até STATS_WAIT_MS do início do jogo, tentando a cada STATS_RETRY_MS
const STATS_WAIT_MS = 4 * 3600_000, STATS_RETRY_MS = 10 * 60_000, STATS_WAIT = "Aguardando estatísticas";
// deno-lint-ignore no-explicit-any
async function needsStats(sb: any, m: Started): Promise<boolean> {
  const { data } = await sb.from("bet_selections").select("market, pick").eq("match_id", m.id).eq("status", "pending");
  return ((data ?? []) as { market: string; pick: string }[]).some((s) =>
    s.market === "bb" ? s.pick.split("|").some((l) => STAT_RE.test(l.split(":")[0])) : STAT_RE.test(s.market));
}
// deno-lint-ignore no-explicit-any
async function waitStats(sb: any, m: Started): Promise<boolean> {
  if (Date.now() - Date.parse(m.starts_at) > STATS_WAIT_MS) return false;
  const need = await needsStats(sb, m);
  if (need) await sb.from("matches").update({ suspended_until: new Date(Date.now() + STATS_RETRY_MS).toISOString(), suspend_reason: STATS_WAIT }).eq("id", m.id);
  return need;
}
const RESCHEDULED_MS = 15 * 60_000, NOT_PLAYED_MS = 6 * 3600_000;
// liga sem 365Scores para conferir: a API-Football às vezes deixa "NS"/"PST" por horas e só depois publica o placar (ex.: La Fama x Caiquetio)
const NOT_PLAYED_NO365_MS = 24 * 3600_000;
// jogo adiado ou cancelado na fonte: seleções viram odd 1 (devolvidas) e o resto do bilhete segue
// deno-lint-ignore no-explicit-any
async function voidMatch(sb: any, id: number): Promise<string | null> {
  const { error } = await sb.rpc("admin_void_match", { p_match: id, p_reason: "Jogo adiado ou cancelado (fonte de dados)" });
  return error?.message ?? null;
}

// jogo criado à mão (sem external_id, ex.: só para o bolão): resultado pelo 365Scores, 1 vez por minuto (cron rotate, que nunca é pulado pela trava do ao vivo)
// deno-lint-ignore no-explicit-any
async function manual365(sb: any, errors: string[]): Promise<number> {
  const { data } = await sb.from("matches").select("id, home, away, starts_at, status, ext365_id")
    .is("external_id", null).eq("sport", "Futebol").in("status", ["open", "live"]).lt("starts_at", new Date().toISOString());
  let n = 0;
  for (const m of data ?? []) {
    const r = await result365(m).catch(() => null);
    if (!r) continue;
    if (r.void) { const e = await voidMatch(sb, m.id); if (e) errors.push(`${m.home} x ${m.away}: ${e}`); else n++; continue; }
    if (!r.done) { if (m.status !== "live") await sb.from("matches").update({ status: "live", ext365_id: r.id }).eq("id", m.id); continue; }
    const { error } = await sb.from("matches").update({ ext365_id: r.id, score_home: r.home, score_away: r.away,
      ht_home: r.ht?.home ?? null, ht_away: r.ht?.away ?? null, period: "FT" }).eq("id", m.id);
    const { error: e2 } = error ? { error } : await sb.rpc("settle_match", { p_match: m.id, p_result: r.home > r.away ? "home" : r.home < r.away ? "away" : "draw" });
    if (e2) errors.push(`${m.home} x ${m.away}: ${e2.message}`); else n++;
  }
  return n;
}

// liquida o jogo encerrado; false = ainda esperando as estatísticas
// deno-lint-ignore no-explicit-any
// liga só oferece escanteios/cartões/chutes se 90% dos jogos liquidados aqui nos últimos 30 dias tiveram o dado
// (liga com menos de 5 jogos: amostra da 365Scores); a trigger a0_stat_markets tira os mercados das ligas sem (tabela league_stats)
const COVER_TTL_MS = 12 * 3600_000, COVER_MAX = 8;
async function refreshCoverage(sb: Admin, cand: Map<string, MatchRef[]>): Promise<void> {
  if (!cand.size) return;
  const names = [...cand.keys()];
  const { data: known } = await sb.from("league_stats").select("league, checked_at").in("league", names);
  const fresh = new Set((known ?? []).filter((k: { checked_at: string }) => Date.now() - Date.parse(k.checked_at) < COVER_TTL_MS).map((k: { league: string }) => k.league));
  const todo = names.filter((n) => !fresh.has(n)).slice(0, COVER_MAX);
  if (!todo.length) return;
  type H = { league: string; home: string; away: string; starts_at: string; corners_home: number | null; cards_home: number | null; shots_home: number | null; sot_home: number | null };
  const { data: hist } = await sb.from("matches").select("league, home, away, starts_at, corners_home, cards_home, shots_home, sot_home")
    .eq("status", "settled").in("league", todo).gte("starts_at", new Date(Date.now() - 30 * 86400_000).toISOString()).order("starts_at");
  const at = new Date().toISOString();
  const rows = await Promise.all(todo.map(async (league) => {
    const h = ((hist ?? []) as H[]).filter((x) => x.league === league);
    // o 365Scores lista os jogos já encerrados de forma mais completa que os próximos: tenta primeiro os liquidados
    let c = null;
    for (const m of [...h.slice(-3), ...cand.get(league)!]) if ((c = await coverage365(m).catch(() => null))) break;
    // com 5+ jogos liquidados o histórico decide (90% com o número); a amostra da 365 só vale para liga nova
    const ok = (k: keyof H) => h.filter((x) => x[k] != null).length >= 0.9 * h.length;
    const has = (k: "corners" | "cards" | "shots", ...ks: (keyof H)[]) => h.length >= 5 ? ks.every(ok) : !!c?.[k];
    return { league, corners: has("corners", "corners_home"), cards: has("cards", "cards_home"),
      shots: has("shots", "shots_home", "sot_home"), checked_at: at };
  }));
  await sb.from("league_stats").upsert(rows);
}
// a 365Scores corrige escanteios/cartões/chutes alguns minutos depois do apito (Aston Villa x PSG: 5 x 5 no apito, 6 x 5 depois):
// com aposta que depende deles, só liquida quando a mesma leitura se repete após STATS_STABLE_MS
const STATS_STABLE_MS = 10 * 60_000, STATS_STABLE_RETRY_MS = 60_000;
// 365Scores e API-Football com o mesmo número no fim do jogo: paga sem esperar a 365 estabilizar.
// Compara só o que tem aposta pendente. Faltas: 365 x ESPN. Laterais só a 365 tem, então esperam (hold: paga o resto antes).
const STAT_FAM: [RegExp, "corners" | "cards" | "shots" | "sot" | "fouls" | null][] = [[/^(c1x2|co\d+|ch\d+|ca\d+)$/, "corners"],
  [/^(k\d+|kh\d+|ka\d+)$/, "cards"], [/^(s(\d+|1x2)|sh\d+|sa\d+)$/, "shots"], [/^t(\d+|1x2)$/, "sot"], [/^fo\d+$/, "fouls"], [/^th\d+$/, null]];
type Agree = { hold: string | null } | false;
// r = a mesma leitura da 365 que saveStats gravou (o que settle_match usa)
// deno-lint-ignore no-explicit-any
async function statsAgree(sb: any, feed: { corners?: (id: string) => Promise<FeedStats | null> }, m: Started, fixture: string, r: R365): Promise<Agree> {
  if (!feed.corners) return false;
  const { data } = await sb.from("bet_selections").select("market, pick").eq("match_id", m.id).eq("status", "pending");
  const fams = new Set<string | null>();
  for (const x of (data ?? []) as { market: string; pick: string }[]) {
    for (const mk of x.market === "bb" ? x.pick.split("|").map((l) => l.split(":")[0]) : [x.market]) {
      const f = STAT_FAM.find(([re]) => re.test(mk)); if (f) fams.add(f[1]);
    }
  }
  const th = fams.delete(null), fo = fams.delete("fouls");
  if (!r) return false;
  const [c, e] = await Promise.all([fams.size ? feed.corners(fixture).catch(() => null) : null, fo ? espnStats(m).catch(() => null) : null]);
  const same = (a?: { home: number; away: number } | null, b?: { home: number; away: number } | null) => !!a && !!b && a.home === b.home && a.away === b.away;
  const af = c && { corners: { home: c.home, away: c.away }, cards: c.cards, shots: c.shots, sot: c.sot };
  // família que não bate espera sozinha (hold); as que batem pagam já
  const bad = [...fams].filter((f) => !same(r.stats[f as "corners"], af?.[f as "corners"]));
  const foOk = fo && same(r.stats.fouls, e?.fouls);
  if (bad.length === fams.size && !foOk) return false;
  const src = (f: string | null) => STAT_FAM.find(([, x]) => x === f)![0].source.slice(1, -1);
  const hold = [...bad, ...(th ? [null] : []), ...(fo && !foOk ? ["fouls"] : [])].map(src);
  return { hold: hold.length ? `^(${hold.join("|")})$` : null };
}
// deno-lint-ignore no-explicit-any
async function statsStable(sb: any, m: Started): Promise<boolean> {
  const { data } = await sb.from("matches").select("corners_home, corners_away, cards_home, cards_away, shots_home, shots_away, sot_home, sot_away, fouls_home, fouls_away, throwins_home, throwins_away, stats_check")
    .eq("id", m.id).single();
  if (!data) return true;
  const { stats_check: prev, ...cur } = data;
  const key = JSON.stringify(cur);
  if (prev?.key === key && Date.now() - Date.parse(prev.at) >= STATS_STABLE_MS) return true;
  if (prev?.key !== key) await sb.from("matches").update({ stats_check: { key, at: new Date().toISOString() } }).eq("id", m.id);
  if (Date.now() - Date.parse(m.starts_at) > STATS_WAIT_MS) return true;
  await sb.from("matches").update({ suspended_until: new Date(Date.now() + STATS_STABLE_RETRY_MS).toISOString(), suspend_reason: STATS_WAIT }).eq("id", m.id);
  return false;
}
async function settleFinished(sb: any, feed: { corners?: (id: string) => Promise<FeedStats | null> }, m: Started, fixture: string, result: string): Promise<{ error?: string; waiting?: boolean }> {
  // enquanto espera as estatísticas, os mercados de placar já pagam
  const wait = async () => { await sb.rpc("settle_match_score", { p_match: m.id, p_result: result }); return { waiting: true }; };
  if (m.suspend_reason === STATS_WAIT && Date.parse(m.suspended_until ?? "") > Date.now()) return wait();
  const saved = await saveStats(sb, feed, m, fixture);
  if (!saved.ok) { if (await waitStats(sb, m)) return wait(); }
  else if (await needsStats(sb, m)) {
    const agree = await statsAgree(sb, feed, m, fixture, saved.r);
    if (agree && agree.hold) await sb.rpc("settle_match_stats", { p_match: m.id, p_result: result, p_hold: agree.hold });
    if ((!agree || agree.hold) && !(await statsStable(sb, m))) return wait();
  }
  const { error } = await sb.rpc("settle_match", { p_match: m.id, p_result: result });
  return { error: error?.message };
}
// "adiado/cancelado" na API-Football às vezes chega no horário do jogo e o jogo acontece (ex.: America de Cali x Inter Bogotá):
// antes de anular confere no 365Scores. Encerrado lá = liquida com o placar de lá; adiado lá ou NOT_PLAYED_MS sem acontecer = anula;
// senão segue suspenso e é conferido de novo na próxima rodada
// deno-lint-ignore no-explicit-any
async function sourceVoid(sb: any, feed: { corners?: (id: string) => Promise<FeedStats | null> }, m: Started, fixture: string, from = Date.parse(m.starts_at)): Promise<{ error?: string; waiting?: boolean }> {
  const r = await result365(m).catch(() => null);
  if (r?.done) {
    const { error } = await sb.from("matches").update({ ext365_id: r.id, score_home: r.home, score_away: r.away,
      ht_home: r.ht?.home ?? null, ht_away: r.ht?.away ?? null, period: "FT" }).eq("id", m.id);
    if (error) return { error: error.message };
    return settleFinished(sb, feed, { ...m, ext365_id: r.id }, fixture, r.home > r.away ? "home" : r.home < r.away ? "away" : "draw");
  }
  if (!r?.void && Date.now() - from <= (r ? NOT_PLAYED_MS : NOT_PLAYED_NO365_MS)) return { waiting: true };
  const e = await voidMatch(sb, m.id);
  return { error: e ?? undefined };
}

function marginMarkets(mk: Markets | null | undefined, marginPct: number): Markets | null {
  if (!mk) return null;
  if (!(marginPct > 0)) return mk;
  return Object.fromEntries(Object.entries(mk).map(([k, o]) => {
    const book = Object.values(o).reduce((a, x) => a + 1 / x, 0) / (k === "dc" ? 2 : 1);
    return [k, Object.fromEntries(Object.entries(o).map(([p, x]) => [p, Math.max(1.01, Math.floor((x * book / (1 + marginPct / 100)) * 100) / 100)]))];
  }));
}

// escudos: copiados da API para o Storage do site (bucket público "logos"); o site nunca carrega a imagem da API direto
const LOGO_RE = /^https:\/\/media\.api-sports\.io\/(football|basketball)\/(teams|leagues)\/(\d+)\.png$/;
const mirrored = new Set<string>();
// deno-lint-ignore no-explicit-any
async function mirrorLogo(sb: any, url?: string | null): Promise<string | null> {
  if (!url) return null;
  const m = url.match(LOGO_RE);
  if (!m) return url;
  const path = `${m[1] === "football" ? "" : m[1] + "/"}${m[2]}/${m[3]}.png`;
  const pub = sb.storage.from("logos").getPublicUrl(path).data.publicUrl as string;
  if (mirrored.has(path)) return pub;
  const head = await fetch(pub, { method: "HEAD" }).catch(() => null);
  if (head?.ok) { mirrored.add(path); return pub; }
  try {
    const img = await fetch(url);
    if (!img.ok) return url;
    const { error } = await sb.storage.from("logos").upload(path, await img.arrayBuffer(), { contentType: "image/png", upsert: true, cacheControl: "31536000" });
    if (error) return url;
    mirrored.add(path);
    return pub;
  } catch { return url; }
}

type Started = { id: number; external_id: string; home: string; away: string; score_home: number | null; score_away: number | null; suspended_until: string | null;
  odd_home: number | null; odd_draw: number | null; odd_away: number | null; home_logo?: string | null; cashout_odds?: Record<string, number> | null;
  suspend_reason?: string | null; odds_at?: string | null; odds_seen_at?: string | null; period?: string | null; starts_at: string; ext365_id?: number | null;
  bb_lh?: number | string | null; bb_la?: number | string | null };
// odd que salta de uma leitura para a outra costuma ser lance (gol, pênalti, expulsão) antes de o placar chegar.
// Mede em pontos de probabilidade (1/odd): zebra subindo 8 → 9,5 no fim do jogo (12,5% → 10,5%) não trava; gol (2,0 → 1,4 = 50% → 71%) trava.
const JUMP_LOCK_MS = 45_000;
const oddsJump = (m: Started, o: { home?: number | null; draw?: number | null; away?: number | null }, pts: number) =>
  pts > 0 && (["home", "draw", "away"] as const).some((k) => {
    const a = Number(m[`odd_${k}`]), b = Number(o[k]);
    return a > 1 && b > 1 && Math.abs(1 / b - 1 / a) * 100 >= pts;
  });
// placar mudou desde a última leitura = gol (o evento de gol da API às vezes chega depois do placar)
const GOAL_LOCK_MS = 90_000;
// busca completa: ligas com jogo dentro deste prazo atualizam a cada rodada; as demais em rodízio (modo rotate, cron a cada minuto)
const NEAR_MS = 6 * 3600_000;
// ligas por chamada do rodízio: o catálogo inteiro (~400 ligas) numa execução só estoura o limite de recursos da Edge Function (546)
const ROTATE = 6;
// o /odds/live da API-Football às vezes vem parcial (uma leitura sem parte dos jogos, ~60 s): segura as últimas odds por até este prazo
const ODDS_GAP_MS = 120_000;
const LIVE_PAR = 16, LIVE_BUSY_MS = 90_000;
const SOURCE_LOCKS = ["Mercado suspenso nas casas", "Mercado travado na fonte", "Odds desatualizadas na fonte", "Odds invertidas na fonte", "Placar desatualizado na fonte"];
const scoreChanged = (m: Started, home?: number | null, away?: number | null) =>
  home != null && away != null && m.score_home != null && m.score_away != null && (home !== m.score_home || away !== m.score_away);

// ao vivo tem prioridade: a busca completa para com 20% da cota e o ao vivo só para perto de zerar
const fullReserve = (limit: number) => Math.max(20, Math.floor(limit * 0.2));
const liveReserve = (limit: number) => Math.max(20, Math.floor(limit * 0.005));
// saldo lido nesta hora e no mesmo dia UTC (a cota da API reinicia à meia-noite UTC)
const freshRemaining = (at: string) => Date.now() - Date.parse(at) < 3600_000 && new Date(at).toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = await adminClient(req);
  if (sb instanceof Response) return sb;
  const body: { mode?: string; leagues?: unknown[] } | null = await req.json().catch(() => ({}));
  // full do cron roda em segundo plano: a chamada do pg_net fecha na hora e não segura o ao vivo e o goal-guard (~2 min a cada 15)
  if (body?.mode === "model") return runModel(sb);
  if (body?.mode === "basket") return runBasket(sb);
  if (body?.mode === "basket_live") return runBasketLive(sb);
  if (body?.mode === "pool_find" || body?.mode === "pool_add") return poolGame(sb, body as { mode: string; date?: string; fixture?: number });
  if (body?.mode !== "live" && body?.mode !== "rotate" && !Array.isArray(body?.leagues) && req.headers.get("x-cron-secret")) {
    EdgeRuntime.waitUntil(run(req, sb, body).catch((e) => console.error("sync-odds full", e)));
    return json({ modo: "full", segundo_plano: true }, 202);
  }
  // ao vivo do cron também em segundo plano (pg_net espera o lote inteiro: segurava o próximo ao vivo por ~80 s e as odds venciam);
  // uma rodada por vez: a seguinte pula enquanto a anterior não termina (até LIVE_BUSY_MS)
  if (body?.mode === "live" && req.headers.get("x-cron-secret")) {
    // trava atômica: só uma chamada consegue trocar o valor livre (0 ou vencido) pelo próprio carimbo
    const t = Date.now();
    await sb.from("settings").upsert({ key: "live_busy", value: 0, label: "Ao vivo em andamento (sync-odds) — não editar" }, { onConflict: "key", ignoreDuplicates: true });
    const { data: got } = await sb.from("settings").update({ value: t, updated_at: new Date().toISOString() })
      .eq("key", "live_busy").lt("value", t - LIVE_BUSY_MS).select("key");
    if (!got?.length) return json({ modo: "live", pulado: "rodada anterior em andamento" });
    const free = () => sb.from("settings").update({ value: 0 }).eq("key", "live_busy").eq("value", t);
    EdgeRuntime.waitUntil(run(req, sb, body).catch((e) => console.error("sync-odds live", e)).finally(free));
    return json({ modo: "live", segundo_plano: true }, 202);
  }
  return run(req, sb, body);
});

// Admin → Bolão: jogos de qualquer data (a busca normal só traz 7 dias e só jogos com odds); o jogo entra sem odds e a sincronização completa as odds depois
// deno-lint-ignore no-explicit-any
async function poolGame(sb: any, body: { mode: string; date?: string; fixture?: number }): Promise<Response> {
  const key = Deno.env.get("API_FOOTBALL_KEY") || Deno.env.get("ODDS_API_KEY");
  if (!key) return json({ error: "API-Football não configurada" });
  // deno-lint-ignore no-explicit-any
  const af = async (path: string): Promise<any[]> => {
    const r = await fetch(`https://v3.football.api-sports.io${path}`, { headers: { "x-apisports-key": key } });
    if (!r.ok) throw new Error(`API-Football ${r.status}`);
    return (await r.json()).response ?? [];
  };
  try {
    if (body.mode === "pool_find") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date ?? "")) return json({ error: "Data inválida" });
      const soon = Date.now() + 10 * 60e3;
      const fx = (await af(`/fixtures?date=${body.date}&timezone=America/Sao_Paulo`))
        .filter((f) => ["NS", "TBD"].includes(f.fixture.status.short) && new Date(f.fixture.date).getTime() > soon);
      return json({ jogos: fx.map((f) => ({ fixture: f.fixture.id, starts_at: f.fixture.date, home: f.teams.home.name, away: f.teams.away.name, league: afName(f.league) }))
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at)) });
    }
    const [f] = await af(`/fixtures?id=${Number(body.fixture)}`);
    if (!f) return json({ error: "Jogo não encontrado na API" });
    const ext = `af${f.league.id}:${f.fixture.id}`;
    const { data: cur } = await sb.from("matches").select("id, status").eq("external_id", ext).maybeSingle();
    if (cur) return json({ id: cur.id, status: cur.status });
    const { data, error } = await sb.from("matches").insert({
      external_id: ext, sport: "Futebol", league: afName(f.league), home: f.teams.home.name, away: f.teams.away.name, starts_at: f.fixture.date, status: "open",
      home_logo: await mirrorLogo(sb, f.teams.home.logo), away_logo: await mirrorLogo(sb, f.teams.away.logo), league_logo: await mirrorLogo(sb, f.league.logo),
    }).select("id").single();
    return error ? json({ error: error.message }) : json({ id: data.id, status: "open" });
  } catch (e) {
    return json({ error: (e as Error).message });
  }
}

type Admin = Exclude<Awaited<ReturnType<typeof adminClient>>, Response>;
async function run(req: Request, sb: Admin, body: { mode?: string; leagues?: unknown[] } | null): Promise<Response> {
  let feed;
  try { feed = getProvider(); } catch (e) { return json({ error: (e as Error).message }); }
  const mode = body?.mode === "live" ? "live" : "full";
  const rotate = body?.mode === "rotate";
  let only: string[] | null = mode === "full" && Array.isArray(body?.leagues) ? body.leagues.map(String) : rotate ? [] : null;
  // jogos de fontes antigas saem do catálogo e são liquidados pelo mesmo jogo da fonte atual
  if (feed.prefix && !only) await sb.rpc("sync_orphan_matches", { p_prefix: feed.prefix });

  // jogos já iniciados e ainda não liquidados (ao vivo)
  const { data: started } = await sb.from("matches").select("id, external_id, home, away, score_home, score_away, suspended_until, odd_home, odd_draw, odd_away, home_logo, cashout_odds, suspend_reason, odds_at, odds_seen_at, period, starts_at, ext365_id, bb_lh, bb_la")
    .in("status", ["open", "live"]).lt("starts_at", new Date().toISOString()).not("external_id", "is", null);
  const startedBySport = new Map<string, Started[]>();
  const sportOf = (ext: string) => {
    const k = ext.split(":")[0];
    return k.startsWith(feed.prefix) ? k.slice(feed.prefix.length) : null;
  };
  for (const m of started ?? []) {
    const sport = sportOf(m.external_id);
    if (!sport) continue;
    if (!startedBySport.has(sport)) startedBySport.set(sport, []);
    startedBySport.get(sport)!.push(m);
  }
  let sports = mode === "live"
    ? [...startedBySport.keys()]
    : only ?? (Deno.env.get("ODDS_SPORTS") || feed.defaultSports).split(",").map((s) => s.trim()).filter(Boolean);
  const { data: cfg } = await sb.from("settings").select("key, value, updated_at")
    .in("key", ["odds_margin_pre", "odds_margin_live", "feed_remaining", "feed_limit", "odds_jump_pct", "odds_adjust", "live_odd_max", "odds_extra_pct", "odd_max", "feed_cache", "odds_live_pct"]);
  feed.cache?.load(cfg?.find((c) => c.key === "feed_cache")?.value);
  const margin = (k: string) => Number(cfg?.find((c) => c.key === k)?.value ?? 0) || 0;
  // teto por palpite em todos os mercados (odd_max); ao vivo vale o menor entre ele e o live_odd_max
  const preCap = margin("odd_max");
  const liveCap = [preCap, margin("live_odd_max")].filter((x) => x > 1).reduce((x, y) => Math.min(x, y), Infinity);
  const adjust = cfg?.find((c) => c.key === "odds_adjust")?.value as Adjust | undefined;
  const errors: string[] = [];
  let updated = 0, settled = 0, waiting = 0;
  const saveRemaining = async () => {
    const left = feed.remaining();
    const at = new Date().toISOString();
    if (left != null) await sb.from("settings").upsert({ key: "feed_remaining", value: Number(left), label: "Consultas restantes hoje na API de odds", updated_at: at });
    const lim = feed.limit?.();
    if (lim) await sb.from("settings").upsert({ key: "feed_limit", value: lim, label: "Cota da API de odds (por dia ou por hora, conforme o plano)", updated_at: at });
  };

  const rem = cfg?.find((c) => c.key === "feed_remaining");
  const lim = Number(cfg?.find((c) => c.key === "feed_limit")?.value) || 7500;

  if (rotate) settled += await manual365(sb, errors).catch((e) => { errors.push(`manual: ${e.message}`); return 0; });
  // ao vivo com feed próprio: 1 rodada para todos os jogos (placar, odds, suspensão e resultado)
  if (mode === "live" && feed.live) {
    const ids = [...startedBySport.values()].flat();
    if (!ids.length) return json({ modo: mode, jogos_atualizados: 0, jogos_liquidados: 0, creditos_restantes: null, errors });
    if (rem && Number(rem.value) < liveReserve(lim) && freshRemaining(rem.updated_at)) {
      return json({ modo: mode, pulado: "cota diária da API quase no fim", creditos_restantes: rem.value, errors });
    }
    const byId = new Map(ids.map((m) => [m.external_id.split(":")[1], m]));
    const ms: Record<string, number> = {};
    try {
      // jogos que ainda não começaram ou foram adiados: entram no "ao vivo" quando começam; por id só 1 vez por minuto
      const idle = new Set(ids.filter((m) => !m.period || ["NS", "TBD", "PST"].includes(m.period)).map((m) => m.external_id.split(":")[1]));
      const slot = Math.floor(Date.now() / 10_000);
      const statsFor = slot % LIVE_STATS_365 === 0 ? await bbStatMatches(sb, ids.map((m) => m.id)).catch(() => new Set<number>()) : new Set<number>();
      // jogos em paralelo: em sequência, 240 jogos levavam ~80 s por rodada e as odds passavam de 45 s (cadeado no site)
      const t0 = Date.now(), ups = await feed.live([...byId.keys()], idle);
      ms.fonte = Date.now() - t0;
      await pool(ups, LIVE_PAR, async (u) => {
        const m = byId.get(u.id);
        if (!m) return;
        // remarcado sem "PST" na fonte: segue "NS" com outra data. Volta a ser jogo aberto na data nova (bilhetes seguem valendo);
        // sem data nova e NOT_PLAYED_MS depois do horário, não foi realizado: anula as seleções como jogo adiado
        if (u.period === "NS" || u.period === "TBD") {
          const next = Date.parse(u.starts_at ?? ""), was = Date.parse(m.starts_at);
          if (next > Date.now() && next - was > RESCHEDULED_MS) {
            const { error } = await sb.from("matches").update({ status: "open", starts_at: new Date(next).toISOString(), period: null, minute: null,
              score_home: null, score_away: null, ht_home: null, ht_away: null, suspended_until: null, suspend_reason: null, synced_at: new Date().toISOString() }).eq("id", m.id);
            if (error) errors.push(`${m.home} x ${m.away}: ${error.message}`); else updated++;
            return;
          }
          // horário revisado na fonte (mesmo que já passou) conta como o novo horário do jogo
          if (Date.now() - Math.max(was, next || 0) > NOT_PLAYED_MS) {
            const r = await sourceVoid(sb, feed, m, u.id, Math.max(was, next || 0));
            if (r.error) errors.push(`${m.home} x ${m.away}: ${r.error}`); else if (!r.waiting) settled++;
            return;
          }
        }
        const patch: Record<string, unknown> = { synced_at: new Date().toISOString() };
        if (u.home != null && u.away != null) { patch.score_home = u.home; patch.score_away = u.away; }
        if (u.ht) { patch.ht_home = u.ht.home; patch.ht_away = u.ht.away; }
        if (!u.completed && !u.cancelled) patch.status = "live";
        if (u.minute != null) patch.minute = u.minute;
        if (u.period !== undefined) patch.period = u.period;
        if (u.home_logo && !m.home_logo?.includes("/storage/v1/object/public/logos/")) { patch.home_logo = await mirrorLogo(sb, u.home_logo); patch.away_logo = await mirrorLogo(sb, u.away_logo); patch.league_logo = await mirrorLogo(sb, u.league_logo); }
        // uma suspensão nova nunca encurta a que já está valendo (ex.: 90 s do gol)
        const lockedUntil = Date.parse(m.suspended_until ?? "") || 0;
        let jumped = false;
        const seen = Date.parse(m.odds_seen_at ?? "") || 0;
        const bridged = !!u.absent && !u.suspended && !u.completed && !u.cancelled && m.odd_home != null && Date.now() - seen < ODDS_GAP_MS;
        if (bridged) { u.markets = undefined; patch.odds_at = patch.synced_at; }
        // placar igual e o favorito do pré-jogo (gols esperados) virou zebra nas odds: fonte com mando trocado (River 0 x 0 a 5,70)
        const lh = Number(m.bb_lh) || 0, la = Number(m.bb_la) || 0, oh = u.odds?.home ?? 0, oa = u.odds?.away ?? 0;
        if (oh > 1 && oa > 1 && !u.completed && u.home != null && u.home === u.away && lh > 0 && la > 0
            && ((lh / la >= 1.6 && oh > oa * 1.5) || (la / lh >= 1.6 && oa > oh * 1.5))) {
          u.odds = null; u.markets = null; u.suspended = "Odds invertidas na fonte";
        }
        const co: Record<string, number> = { ...(m.cashout_odds ?? {}) };
        if (u.odds) {
          // ao vivo: odds da fonte sem o ajuste do Gerenciar odds, só o % do ao vivo (odds_live_pct), com teto
          const raw = shiftOdds(applyMargin(u.odds, margin("odds_margin_live")), margin("odds_live_pct"));
          const o = capOdds(raw, liveCap);
          for (const k of Object.keys(co)) if (k.startsWith("1x2:")) delete co[k];
          Object.assign(co, overCap(raw, null, liveCap));
          // odds paradas há mais de 20 s (mercado estava fora): a diferença acumulou, não é salto
          jumped = Date.now() - seen < 20_000 && oddsJump(m, o, margin("odds_jump_pct"));
          patch.odd_home = o.home; patch.odd_draw = o.draw; patch.odd_away = o.away;
          patch.odds_at = patch.synced_at; patch.odds_seen_at = patch.synced_at;
        }
        if (u.markets !== undefined) {
          const raw = adjustMarkets(marginMarkets(u.markets, margin("odds_margin_live")), null, margin("odds_live_pct"));
          patch.markets = capMarkets(raw, liveCap);
          for (const k of Object.keys(co)) if (!k.startsWith("1x2:")) delete co[k];
          Object.assign(co, overCap(null, raw, liveCap));
        }
        if (u.odds || u.markets !== undefined) patch.cashout_odds = Object.keys(co).length ? co : null;
        if (scoreChanged(m, u.home, u.away) && !u.completed) {
          patch.suspended_until = new Date(Date.now() + GOAL_LOCK_MS).toISOString(); patch.suspend_reason = "Gol";
        } else if ((u.cancelled || u.voided) && m.suspend_reason === STATS_WAIT && lockedUntil > Date.now()) { /* mantém a espera das estatísticas */ }
        else if (u.cancelled || u.voided) { patch.suspended_until = new Date(Date.now() + 600_000).toISOString(); patch.suspend_reason = "Jogo adiado ou cancelado"; }
        else if (jumped && !u.completed && lockedUntil < Date.now() + JUMP_LOCK_MS) {
          patch.suspended_until = new Date(Date.now() + JUMP_LOCK_MS).toISOString(); patch.suspend_reason = "Odds em movimento brusco";
        }
        // trava que veio da fonte (mercado fora/travado): libera assim que as odds voltam
        else if (u.odds && !u.suspended && lockedUntil > Date.now() && SOURCE_LOCKS.includes(m.suspend_reason ?? "")) patch.suspended_until = new Date().toISOString();
        else if (lockedUntil > Date.now() + 30_000) { /* mantém a suspensão mais longa */ }
        else if (u.suspended) { patch.suspended_until = new Date(Date.now() + 30_000).toISOString(); patch.suspend_reason = u.suspended; }
        else if (!u.odds && !u.completed && !bridged) { patch.suspended_until = new Date(Date.now() + 30_000).toISOString(); patch.suspend_reason = "Mercado suspenso nas casas"; }
        const { error } = await sb.from("matches").update(patch).eq("id", m.id);
        if (error) { errors.push(`${m.home} x ${m.away}: ${error.message}`); return; }
        updated++;
        if (statsFor.has(m.id) && !u.completed && !u.cancelled && !u.voided && !idle.has(u.id)) await liveStats(sb, feed, m, u.id, slot);
        if (u.voided || u.cancelled) {
          // segue suspenso (10 min acima) enquanto o 365Scores não confirma
          const r = await sourceVoid(sb, feed, m, u.id);
          if (r.error) errors.push(`${m.home} x ${m.away}: ${r.error}`); else if (r.waiting) waiting++; else settled++;
        } else if (u.regular && !u.completed && u.home != null && u.away != null) {
          // prorrogação/pênaltis: o placar dos 90 min já é final, os mercados de placar pagam na hora; estatísticas esperam o fim
          const { error: e } = await sb.rpc("settle_match_score", { p_match: m.id, p_result: u.home > u.away ? "home" : u.home < u.away ? "away" : "draw" });
          if (e) errors.push(`${m.home} x ${m.away}: ${e.message}`);
        } else if (u.completed && u.home != null && u.away != null) {
          const result = u.home > u.away ? "home" : u.home < u.away ? "away" : "draw";
          const r = await settleFinished(sb, feed, m, u.id, result);
          if (r.error) errors.push(`${m.home} x ${m.away}: ${r.error}`); else if (r.waiting) waiting++; else settled++;
        }
      });
      ms.jogos = Date.now() - t0 - ms.fonte;
    } catch (e) {
      errors.push(`ao vivo: ${(e as Error).message}`);
    }
    await saveRemaining();
    return json({ modo: mode, jogos_atualizados: updated, jogos_liquidados: settled, aguardando_estatisticas: waiting, creditos_restantes: feed.remaining(), ms, errors });
  }

  if (rem && Number(rem.value) < fullReserve(lim) && freshRemaining(rem.updated_at)) {
    return json({ modo: mode, pulado: "cota diária da API reservada para o ao vivo", creditos_restantes: rem.value, errors });
  }

  const nearLeagues = async () => {
    const { data: soon } = await sb.from("matches").select("external_id").eq("status", "open").not("external_id", "is", null)
      .gte("starts_at", new Date().toISOString()).lt("starts_at", new Date(Date.now() + NEAR_MS).toISOString());
    return new Set((soon ?? []).map((m) => sportOf(m.external_id)));
  };

  // ligas com jogo nas próximas 6 h: toda rodada do cron de 15 min
  if (mode === "full" && !only) {
    const near = await nearLeagues();
    sports = sports.filter((s) => near.has(s));
  }

  // as demais (lista fixa + todas as ligas com odds na fonte): ROTATE ligas por minuto, ~1 volta por hora
  // sábado e domingo (horário de Brasília): rodízio só nas horas pares, pra sobrar cota pro ao vivo
  if (rotate) {
    const br = new Date(Date.now() - 3 * 3600_000);
    if ([0, 6].includes(br.getUTCDay()) && br.getUTCHours() % 2 === 1) return json({ modo: "rotate", pulado: "fim de semana, hora ímpar" });
    let all = (Deno.env.get("ODDS_SPORTS") || feed.defaultSports).split(",").map((s) => s.trim()).filter(Boolean);
    if (feed.discover) {
      try { all = [...new Set([...all, ...(await feed.discover())])]; } catch (e) { errors.push(`ligas extras: ${(e as Error).message}`); }
    }
    const near = await nearLeagues();
    all = all.filter((s) => !near.has(s));
    const { data: cur } = await sb.from("settings").select("value").eq("key", "feed_rotate").maybeSingle();
    const start = all.length ? (Number(cur?.value) || 0) % all.length : 0;
    only = sports = [...all, ...all].slice(start, start + Math.min(ROTATE, all.length));
    await sb.from("settings").upsert({ key: "feed_rotate", value: start + sports.length, label: "Posição do rodízio de ligas da API de odds — não editar", updated_at: new Date().toISOString() });
  }

  // 1) jogos e odds; com muitas ligas, cada grupo roda numa execução separada da função
  const GROUP = 8;
  const fanOut = mode === "full" && !only && sports.length > GROUP;
  if (fanOut) {
    const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/sync-odds`;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    for (const h of ["x-cron-secret", "authorization", "apikey"]) { const v = req.headers.get(h); if (v) headers[h] = v; }
    const groups = Array.from({ length: Math.ceil(sports.length / GROUP) }, (_, i) => sports.slice(i * GROUP, (i + 1) * GROUP));
    // 2 grupos por vez (4 juntos estouravam o limite de recursos, 546); o get() espera quando o limite por minuto da API está perto
    const runGroup = async (leagues: string[]) => {
      try {
        const r = await fetch(url, { method: "POST", headers, body: JSON.stringify({ mode: "full", leagues }) });
        const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
        if (!r.ok || j.error) errors.push(`ligas ${leagues.join(",")}: ${j.error ?? j.message ?? r.status}`);
        updated += Number(j.jogos_atualizados) || 0;
        settled += Number(j.jogos_liquidados) || 0;
        errors.push(...(j.errors ?? []));
      } catch (e) {
        errors.push(`ligas ${leagues.join(",")}: ${(e as Error).message}`);
      }
    };
    for (let i = 0; i < groups.length; i += 2) await Promise.all(groups.slice(i, i + 2).map(runGroup));
  }
  const statCand = new Map<string, MatchRef[]>();
  const syncLeague = async (sport: string) => {
    try {
      const events = await feed.odds(sport);
      const ext = (id: string) => `${feed.prefix}${sport}:${id}`;
      const { data: existing } = await sb.from("matches").select("id, external_id, status")
        .in("external_id", events.map((e) => ext(e.id)));
      const byExt = new Map((existing ?? []).map((m) => [m.external_id, m]));
      const now = Date.now();
      const priced = new Set<string>();
      for (const ev of events) {
        if (!ev.odds) continue;
        if (ev.markets && Object.keys(ev.markets).some((k) => STAT_RE.test(k))) {
          const c = statCand.get(ev.league) ?? [];
          if (c.length < 3) statCand.set(ev.league, [...c, { home: ev.home, away: ev.away, starts_at: ev.commence_time }]);
        }
        const isLive = new Date(ev.commence_time).getTime() <= now;
        const odds = isLive ? capOdds(shiftOdds(applyMargin(ev.odds, margin("odds_margin_live")), margin("odds_live_pct")), liveCap)
          : capOdds(adjustOdds(applyMargin(ev.odds, margin("odds_margin_pre")), adjust), preCap);
        const row = {
          external_id: ext(ev.id), sport: ev.sport, league: ev.league, home: ev.home, away: ev.away,
          starts_at: ev.commence_time, odd_home: odds.home, odd_draw: odds.draw, odd_away: odds.away,
          status: isLive ? "live" : "open",
          ...(ev.markets !== undefined ? { markets: isLive ? capMarkets(adjustMarkets(marginMarkets(ev.markets, margin("odds_margin_live")), null, margin("odds_live_pct")), liveCap)
            : capMarkets(adjustMarkets(marginMarkets(ev.markets, margin("odds_margin_pre")), adjust, margin("odds_extra_pct")), preCap) } : {}),
          ...(ev.home_logo ? { home_logo: await mirrorLogo(sb, ev.home_logo), away_logo: await mirrorLogo(sb, ev.away_logo), league_logo: await mirrorLogo(sb, ev.league_logo) } : {}),
          synced_at: new Date().toISOString(),
        };
        if (ev.sport === "Futebol" && !isLive) {
          const l = await listed365({ home: ev.home, away: ev.away, starts_at: ev.commence_time }).catch(() => null);
          if (l !== null) Object.assign(row, { no365: !l });
        }
        // feed sem ao vivo (The Odds API): o /odds já traz as odds em jogo
        if (isLive && !feed.live) {
          const co = overCap(shiftOdds(applyMargin(ev.odds, margin("odds_margin_live")), margin("odds_live_pct")),
            ev.markets ? adjustMarkets(marginMarkets(ev.markets, margin("odds_margin_live")), null, margin("odds_live_pct")) : null, liveCap);
          Object.assign(row, { odds_at: row.synced_at, cashout_odds: Object.keys(co).length ? co : null });
        }
        priced.add(row.external_id);
        const cur = byExt.get(row.external_id);
        if (cur && !["open", "live"].includes(cur.status)) continue;
        // jogo já começou: odds só do feed ao vivo; o /odds de pré-jogo segue mandando as odds de antes do jogo
        if (cur && isLive && feed.live) continue;
        const { error } = cur
          ? await sb.from("matches").update(row).eq("id", cur.id)
          : await sb.from("matches").insert(row);
        if (error) errors.push(`${ev.home} x ${ev.away}: ${error.message}`);
        else updated++;
      }
      // jogo ao vivo sem odds nas casas = mercado suspenso lá (lance perigoso, VAR...) => suspende aqui também
      const gone = feed.live ? [] : (startedBySport.get(sport) ?? []).filter((m) => !priced.has(m.external_id)).map((m) => m.id);
      if (gone.length) {
        await sb.from("matches").update({
          suspended_until: new Date(now + 60_000).toISOString(), suspend_reason: "Mercado suspenso nas casas",
        }).in("id", gone);
      }
    } catch (e) {
      errors.push(`${sport}: ${(e as Error).message}`);
    }
  };
  if (!fanOut) for (const sport of sports) await syncLeague(sport);
  await refreshCoverage(sb, statCand).catch((e) => errors.push(`cobertura de estatísticas: ${(e as Error).message}`));

  // 2) placar e resultados
  for (const [sport, list] of startedBySport) {
    // cada grupo liquida as próprias ligas; a execução principal só as que estão fora da lista
    if (only ? !only.includes(sport) : fanOut && sports.includes(sport)) continue;
    try {
      const byExt = new Map((await feed.scores(sport, list.map((m) => m.external_id.split(":")[1]))).map((s) => [`${feed.prefix}${sport}:${s.id}`, s]));
      for (const m of list) {
        const s = byExt.get(m.external_id);
        if (!s) continue;
        if (s.voided) {
          const r = await sourceVoid(sb, feed, m, s.id);
          if (r.error) errors.push(`${m.home} x ${m.away}: ${r.error}`); else if (r.waiting) waiting++; else settled++;
          continue;
        }
        const goal = !s.completed && scoreChanged(m, s.home, s.away)
          ? { suspended_until: new Date(Date.now() + GOAL_LOCK_MS).toISOString(), suspend_reason: "Gol" } : {};
        await sb.from("matches").update({ score_home: s.home, score_away: s.away, ...(s.ht ? { ht_home: s.ht.home, ht_away: s.ht.away } : {}), ...goal, ...(s.completed ? {} : { status: "live" }) }).eq("id", m.id);
        if (!s.completed) continue;
        const result = s.home > s.away ? "home" : s.home < s.away ? "away" : "draw";
        const r = await settleFinished(sb, feed, m, s.id, result);
        if (r.error) errors.push(`${m.home} x ${m.away}: ${r.error}`); else if (r.waiting) waiting++; else settled++;
      }
    } catch (e) {
      errors.push(`resultados ${sport}: ${(e as Error).message}`);
    }
  }

  const cache = feed.cache?.dump();
  if (cache) {
    // grupos rodam em paralelo: junta com o que já está salvo
    const { data: cur } = await sb.from("settings").select("value").eq("key", "feed_cache").maybeSingle();
    const old = (cur?.value ?? {}) as Record<string, Record<string, unknown>>;
    const merged = Object.fromEntries(Object.entries(cache).map(([k, v]) => [k, { ...(old[k] ?? {}), ...(v as Record<string, unknown>) }]));
    await sb.from("settings").upsert({ key: "feed_cache", value: { ...old, ...merged }, label: "Cache interno da API de odds (temporada das ligas) — não editar", updated_at: new Date().toISOString() });
  }
  await saveRemaining();
  return json({ modo: mode, ligas: sports.length, jogos_atualizados: updated, jogos_liquidados: settled, aguardando_estatisticas: waiting, creditos_restantes: feed.remaining(), fonte: feed.info?.() ?? null, errors });
}

// ---------- basquete (cron sync-odds-basket a cada 15 min) ----------
// Basquete pela 365Scores (odds da Bet365, ver _shared/basket.ts). Pré-jogo a cada 5 min: lista dos próximos 2 dias e
// linhas de cada jogo (jogo a mais de 6 h só a cada 30 min). Ao vivo a cada 10 s: placar, quarto, odds e resultado.
const BK_AHEAD_MS = 48 * 3600_000, BK_FAR_MS = 6 * 3600_000, BK_FAR_EVERY = 30 * 60_000, BK_NEAR_EVERY = 4 * 60_000;

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

async function bkCfg(sb: Admin) {
  const { data: cfg } = await sb.from("settings").select("key, value")
    .in("key", ["odds_margin_pre", "odds_margin_live", "odds_adjust", "odd_max", "live_odd_max", "odds_extra_pct", "odds_jump_pct", "odds_live_pct"]);
  const num = (k: string) => Number(cfg?.find((c) => c.key === k)?.value ?? 0) || 0;
  const preCap = num("odd_max");
  const liveCap = [preCap, num("live_odd_max")].filter((x) => x > 1).reduce((x, y) => Math.min(x, y), Infinity);
  return { num, preCap, liveCap, adjust: cfg?.find((c) => c.key === "odds_adjust")?.value as Adjust | undefined };
}

async function runBasket(sb: Admin): Promise<Response> {
  const { num, preCap, adjust } = await bkCfg(sb);
  const errors: string[] = [];
  let updated = 0, voided = 0, calls = 0;
  const now = Date.now();
  let list: List365;
  try { list = await bkList(new Date(now - 86400_000), new Date(now + BK_AHEAD_MS)); } catch (e) { return json({ modo: "basket", errors: [(e as Error).message] }); }
  const { data: rows } = await sb.from("matches").select("id, external_id, status, odds_at").like("external_id", `${BK_EXT}%`).in("status", ["open", "live"]);
  const byExt = new Map((rows ?? []).map((m) => [m.external_id as string, m]));
  for (const g of list.games) {
    const cur = byExt.get(BK_EXT + g.id);
    if (!cur || !bkVoid(g)) continue;
    const e = await voidMatch(sb, cur.id);
    if (e) errors.push(`${g.homeCompetitor.name} x ${g.awayCompetitor.name}: ${e}`); else voided++;
  }
  const due = list.games.filter((g) => {
    const start = Date.parse(g.startTime);
    if (g.statusGroup !== 2 || g.odds?.bookmakerId == null || start <= now || start > now + BK_AHEAD_MS) return false;
    const cur = byExt.get(BK_EXT + g.id);
    if (!cur) return true;
    return cur.status === "open" && now - (Date.parse(cur.odds_at ?? "") || 0) > (start - now > BK_FAR_MS ? BK_FAR_EVERY : BK_NEAR_EVERY);
  });
  await pool(due, 6, async (g) => {
    try {
      calls++;
      const { odds, markets } = await bkLines(g.id);
      if (!odds) return;
      const o = capOdds(adjustOdds(applyMargin(odds, num("odds_margin_pre")), adjust), preCap);
      const at = new Date().toISOString(), cur = byExt.get(BK_EXT + g.id);
      const row = {
        external_id: BK_EXT + g.id, ext365_id: g.id, sport: "Basquete", league: bkLeague(g, list), home: g.homeCompetitor.name, away: g.awayCompetitor.name,
        starts_at: new Date(g.startTime).toISOString(), odd_home: o.home, odd_draw: null, odd_away: o.away, status: "open",
        markets: capMarkets(adjustMarkets(marginMarkets(markets, num("odds_margin_pre")), adjust, num("odds_extra_pct")), preCap),
        home_logo: bkTeamLogo(g.homeCompetitor), away_logo: bkTeamLogo(g.awayCompetitor), league_logo: bkLeagueLogo(g.competitionId),
        synced_at: at, odds_at: at,
      };
      const { error } = cur ? await sb.from("matches").update(row).eq("id", cur.id) : await sb.from("matches").insert(row);
      if (error) errors.push(`${row.home} x ${row.away}: ${error.message}`); else updated++;
    } catch (e) {
      errors.push(`${g.homeCompetitor.name} x ${g.awayCompetitor.name}: ${(e as Error).message}`);
    }
  });
  return json({ modo: "basket", jogos_na_lista: list.games.length, consultas_de_odds: calls, jogos_atualizados: updated, jogos_anulados: voided, errors });
}

async function runBasketLive(sb: Admin): Promise<Response> {
  const { num, liveCap } = await bkCfg(sb);
  const errors: string[] = [];
  let updated = 0, settled = 0;
  const { data: rows } = await sb.from("matches").select("id, external_id, home, away, score_home, score_away, suspended_until, suspend_reason, odd_home, odd_draw, odd_away, cashout_odds, odds_seen_at, starts_at")
    .like("external_id", `${BK_EXT}%`).in("status", ["open", "live"]).lte("starts_at", new Date().toISOString());
  await pool((rows ?? []) as Started[], 8, async (m) => {
    try {
      const { game: g, odds, markets } = await bkLines(Number(m.external_id.slice(BK_EXT.length)));
      if (!g) return; // sem atualização: _suspension trava depois de live_stale_secs
      if (bkVoid(g)) {
        const e = await voidMatch(sb, m.id);
        if (e) errors.push(`${m.home} x ${m.away}: ${e}`); else settled++;
        return;
      }
      const at = new Date().toISOString(), h = bkScore(g.homeCompetitor), a = bkScore(g.awayCompetitor);
      const patch: Record<string, unknown> = { synced_at: at };
      if (h != null && a != null && g.statusGroup !== 2) { patch.score_home = h; patch.score_away = a; }
      if (g.statusGroup === 3) { patch.status = "live"; patch.period = [g.statusText, /intervalo/i.test(g.statusText) ? null : g.gameTimeDisplay].filter(Boolean).join(" "); }
      if (bkDone(g)) {
        patch.period = g.statusText;
        await sb.from("matches").update(patch).eq("id", m.id);
        if (h == null || a == null || h === a) { errors.push(`${m.home} x ${m.away}: placar final indefinido`); return; }
        const { error } = await sb.rpc("settle_match", { p_match: m.id, p_result: h > a ? "home" : "away" });
        if (error) errors.push(`${m.home} x ${m.away}: ${error.message}`); else settled++;
        return;
      }
      const lockedUntil = Date.parse(m.suspended_until ?? "") || 0;
      if (odds) {
        const raw = shiftOdds(applyMargin(odds, num("odds_margin_live")), num("odds_live_pct"));
        const rawMk = adjustMarkets(marginMarkets(markets, num("odds_margin_live")), null, num("odds_live_pct"));
        const o = capOdds(raw, liveCap);
        const seen = Date.parse(m.odds_seen_at ?? "") || 0;
        const jumped = Date.now() - seen < 20_000 && oddsJump(m, o, num("odds_jump_pct"));
        const co = overCap(raw, rawMk, liveCap);
        Object.assign(patch, { odd_home: o.home, odd_draw: null, odd_away: o.away, markets: capMarkets(rawMk, liveCap), odds_at: at, odds_seen_at: at, cashout_odds: Object.keys(co).length ? co : null });
        if (jumped && lockedUntil < Date.now() + JUMP_LOCK_MS) Object.assign(patch, { suspended_until: new Date(Date.now() + JUMP_LOCK_MS).toISOString(), suspend_reason: "Odds em movimento brusco" });
        else if (lockedUntil > Date.now() && SOURCE_LOCKS.includes(m.suspend_reason ?? "")) patch.suspended_until = at;
      } else if (lockedUntil < Date.now() + 30_000) {
        Object.assign(patch, { suspended_until: new Date(Date.now() + 30_000).toISOString(), suspend_reason: "Mercado suspenso nas casas" });
      }
      const { error } = await sb.from("matches").update(patch).eq("id", m.id);
      if (error) errors.push(`${m.home} x ${m.away}: ${error.message}`); else updated++;
    } catch (e) {
      errors.push(`${m.home} x ${m.away}: ${(e as Error).message}`);
    }
  });
  return json({ modo: "basket_live", jogos_atualizados: updated, jogos_liquidados: settled, errors });
}

// ---------- Faltas e Laterais (cron sync-odds-model a cada 5 min) ----------
// Nenhuma fonte tem odd desses mercados: grava a média esperada de cada time (365Scores, últimos 8 jogos) e o banco
// monta as linhas e as odds (_model_markets, trigger a0_stat_markets). MODEL_BATCH jogos por rodada, cada um refeito a cada 12 h.
const MODEL_BATCH = 10, MODEL_TTL_MS = 12 * 3600_000, TEAM_TTL_MS = 24 * 3600_000, MODEL_MIN_GAMES = 5;
// deno-lint-ignore no-explicit-any
async function runModel(sb: any): Promise<Response> {
  const now = Date.now();
  const { data: list } = await sb.from("matches").select("id, home, away, starts_at, ext365_id, model_at")
    .eq("status", "open").eq("sport", "Futebol").gt("starts_at", new Date(now + 10 * 60_000).toISOString())
    .lt("starts_at", new Date(now + 48 * 3600_000).toISOString())
    .or(`model_at.is.null,model_at.lt.${new Date(now - MODEL_TTL_MS).toISOString()}`).order("starts_at").limit(MODEL_BATCH);
  const cache = new Map<number, TeamForm>();
  const form = async (id: number, name: string): Promise<TeamForm> => {
    if (cache.has(id)) return cache.get(id)!;
    const { data } = await sb.from("team_stat365").select("*").eq("team_id", id).maybeSingle();
    let f = data && now - Date.parse(data.updated_at) < TEAM_TTL_MS ? data as TeamForm : null;
    if (!f) {
      f = await teamForm365(id, name);
      await sb.from("team_stat365").upsert({ ...f, updated_at: new Date().toISOString() });
    }
    cache.set(id, f);
    return f;
  };
  let priced = 0;
  const errors: string[] = [];
  for (const m of (list ?? []) as (MatchRef & { id: number })[]) {
    try {
      const t = await teams365(m).catch(() => null);
      // média de poucos jogos (sub-21, base nova) dá linha errada: sem 5 jogos de um dos times, o jogo fica sem Faltas/Laterais
      const [h, a] = (t ? await Promise.all([form(t.home.id, t.home.name), form(t.away.id, t.away.name)]) : [null, null])
        .map((f) => (f && f.n >= MODEL_MIN_GAMES ? f : null));
      const mean = (x?: number | null, y?: number | null) => (x != null && y != null ? Math.round(((x + y) / 2) * 100) / 100 : null);
      const patch = { model_at: new Date().toISOString(), fo_lh: mean(h?.fouls_for, a?.fouls_against), fo_la: mean(a?.fouls_for, h?.fouls_against),
        th_lh: mean(h?.throw_for, a?.throw_against), th_la: mean(a?.throw_for, h?.throw_against) };
      const { error } = await sb.from("matches").update(patch).eq("id", m.id);
      if (error) errors.push(`${m.home} x ${m.away}: ${error.message}`);
      else if (patch.fo_lh != null || patch.th_lh != null) priced++;
    } catch (e) {
      errors.push(`${m.home} x ${m.away}: ${(e as Error).message}`);
    }
  }
  return json({ modo: "model", jogos: (list ?? []).length, com_odds: priced, errors });
}
