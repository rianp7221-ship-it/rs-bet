// estatísticas finais da ESPN (grátis, sem chave): terceira fonte para conferir faltas com a 365Scores no apito
import { hits, tokens } from "./names.ts";
import type { MatchRef } from "./stats365.ts";

const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer/all";
type Pair = { home: number; away: number };
export type EspnStats = { fouls: Pair | null; corners: Pair | null; shots: Pair | null; sot: Pair | null };
type Team = { homeAway: string; team: { displayName: string } };
type Ev = { id: string; date: string; status?: { type?: { completed?: boolean } }; competitions?: { competitors?: Team[] }[] };
type Box = { homeAway: string; statistics?: { name: string; displayValue: string }[] };
// deno-lint-ignore no-explicit-any
const get = (u: string): Promise<any> => fetch(u, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null));

// a ESPN agrupa os jogos pelo dia de Nova York (UTC-5)
const days = new Map<string, { at: number; evs: Promise<Ev[]> }>();
function day(t: number): Promise<Ev[]> {
  const d = new Date(t - 5 * 3600_000).toISOString().slice(0, 10).replaceAll("-", ""), c = days.get(d);
  if (c && Date.now() - c.at < 5 * 60_000) return c.evs;
  const evs = get(`${BASE}/scoreboard?dates=${d}&limit=1000`).then((j) => (j?.events ?? []) as Ev[]).catch(() => []);
  days.set(d, { at: Date.now(), evs });
  return evs;
}
const name = (e: Ev, side: string) => e.competitions?.[0]?.competitors?.find((x) => x.homeAway === side)?.team.displayName ?? "";

// null = jogo não achado na ESPN (nome/horário diferente ou liga fora) ou ainda não encerrado lá
export async function espnStats(m: MatchRef): Promise<EspnStats | null> {
  const t = Date.parse(m.starts_at), mh = tokens(m.home), ma = tokens(m.away);
  const near = (await day(t)).filter((e) => Math.abs(Date.parse(e.date) - t) <= 20 * 60_000 &&
    hits(mh, tokens(name(e, "home"))) > 0 && hits(ma, tokens(name(e, "away"))) > 0);
  if (near.length !== 1 || !near[0].status?.type?.completed) return null;
  const teams = ((await get(`${BASE}/summary?event=${near[0].id}`).catch(() => null))?.boxscore?.teams ?? []) as Box[];
  const val = (side: string, k: string) => {
    const s = teams.find((x) => x.homeAway === side)?.statistics?.find((x) => x.name === k);
    const n = s ? Number(s.displayValue) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const pair = (k: string): Pair | null => {
    const home = val("home", k), away = val("away", k);
    return home == null || away == null ? null : { home, away };
  };
  return { fouls: pair("foulsCommitted"), corners: pair("wonCorners"), shots: pair("totalShots"), sot: pair("shotsOnTarget") };
}
