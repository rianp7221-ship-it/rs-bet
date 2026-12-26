// estatísticas finais do 365Scores (escanteios, cartões, chutes): reserva para quando a API principal não tem o dado da liga
import { hits, near, tokens } from "./names.ts";

const BASE = "https://webws.365scores.com/web";
const QS = "appTypeId=5&langId=1&timezoneName=UTC&userCountryId=21";
const get = (u: string) => fetch(u, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(6000) }).then((r) => r.json());
type C365 = { id: number; name: string };
type G365 = { id: number; competitionId: number; startTime: string; statusGroup: number; homeCompetitor: C365; awayCompetitor: C365 };
type S365 = { id: number; competitorId: number; value: string };
export type Stats = { corners: { home: number; away: number } | null; cards: { home: number; away: number } | null;
  shots: { home: number; away: number } | null; sot: { home: number; away: number } | null;
  fouls: { home: number; away: number } | null; throwins: { home: number; away: number } | null };
export type MatchRef = { home: string; away: string; starts_at: string; ext365_id?: number | null };

const dmy = (t: number) => { const d = new Date(t); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`; };
// lado a lado (true) ou invertido (false); null = não é o mesmo jogo. Exige nome parecido nos dois times.
function side(m: MatchRef, g: G365): boolean | null {
  const mh = tokens(m.home), ma = tokens(m.away), gh = tokens(g.homeCompetitor.name), ga = tokens(g.awayCompetitor.name);
  const same = near(mh, gh) && near(ma, ga) ? near(mh, gh) + near(ma, ga) : 0;
  const swap = near(mh, ga) && near(ma, gh) ? near(mh, ga) + near(ma, gh) : 0;
  return same > swap ? true : swap > same ? false : null;
}
const days = new Map<string, { at: number; games: Promise<G365[]> }>();
function day(t: number): Promise<G365[]> {
  const d = dmy(t), c = days.get(d);
  if (c && Date.now() - c.at < 10 * 60_000) return c.games;
  const games = get(`${BASE}/games/allscores/?${QS}&sports=1&startDate=${d}&endDate=${d}&showOdds=false&onlyMajorGames=false`)
    .then((j) => (j?.games ?? []) as G365[]).catch(() => []);
  days.set(d, { at: Date.now(), games });
  return games;
}
async function find(m: MatchRef): Promise<G365 | null> {
  const t = Date.parse(m.starts_at);
  const near = (await day(t)).filter((g) => Math.abs(Date.parse(g.startTime) - t) <= 20 * 60_000 && side(m, g) !== null);
  return near.length === 1 ? near[0] : null;
}
// o jogo está na lista do 365Scores? basta um dos times no mesmo horário (nome escrito diferente não tira o jogo); null = 365 fora do ar
export async function listed365(m: MatchRef): Promise<boolean | null> {
  const t = Date.parse(m.starts_at), games = await day(t);
  if (!games.length) return null;
  const mh = tokens(m.home), ma = tokens(m.away);
  return games.some((g) => {
    if (Math.abs(Date.parse(g.startTime) - t) > 20 * 60_000) return false;
    const gh = tokens(g.homeCompetitor.name), ga = tokens(g.awayCompetitor.name);
    return hits(mh, gh) + hits(ma, ga) + hits(mh, ga) + hits(ma, gh) > 0;
  });
}

type Pair = { home: number; away: number };
// escanteios/cartões/chutes do jogo (casa, fora = ordem do 365Scores)
function parse(j: { statistics?: S365[] } | null, h: number, a: number): Stats {
  const st = (j?.statistics ?? []) as S365[];
  const val = (type: number, team: number) => {
    const s = st.find((x) => x.id === type && x.competitorId === team);
    const n = s ? Number(String(s.value).replace("%", "")) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const pair = (type: number) => { const x = val(type, h), y = val(type, a); return x == null || y == null ? null : { home: x, away: y }; };
  // 0 x 0 em escanteios/chutes é o 365Scores sem o dado (jogo de verdade sempre tem chute); sem escanteios, os cartões 0 x 0 também não são confiáveis
  const real = (p: Pair | null) => (p && p.home + p.away > 0 ? p : null);
  const corners = real(pair(8)), shots = real(pair(3)), yellow = pair(1), red = pair(2);
  return {
    corners,
    cards: corners && yellow && { home: yellow.home + (red?.home ?? 0), away: yellow.away + (red?.away ?? 0) },
    shots, sot: shots && pair(4),
    // 12 = faltas cometidas, 15 = laterais cobrados (37 = faltas sofridas, não usar)
    fouls: real(pair(12)), throwins: real(pair(15)),
  };
}
async function load(m: MatchRef, id: number, live = false): Promise<{ id: number; stats: Stats } | null> {
  const j = await get(`${BASE}/game/stats/?${QS}&games=${id}`);
  const g = (j?.games ?? [])[0] as G365 | undefined;
  if (!g || (g.statusGroup !== 4 && !(live && g.statusGroup === 3))) return null;
  const straight = side(m, g);
  if (straight === null) return null;
  const [h, a] = straight ? [g.homeCompetitor.id, g.awayCompetitor.id] : [g.awayCompetitor.id, g.homeCompetitor.id];
  return { id, stats: parse(j, h, a) };
}
// só com o jogo encerrado lá; cada grupo (escanteios, cartões...) vem null se faltar o dado de um dos times.
// O ext365_id salvo pelo goal-guard às vezes é de outro jogo: se os times não batem, procura o jogo pela data.
// live = true: também com o jogo em andamento (estatísticas parciais, só para o acompanhamento do bilhete)
export async function stats365(m: MatchRef, live = false): Promise<{ id: number; stats: Stats } | null> {
  const saved = m.ext365_id ? await load(m, m.ext365_id, live) : null;
  if (saved) return saved;
  const g = await find(m);
  return g && g.id !== m.ext365_id ? load(m, g.id, live) : null;
}

export type Coverage = { corners: boolean; cards: boolean; shots: boolean };
// o campeonato do jogo tem estatísticas no 365Scores? Olha os últimos 5 jogos encerrados dele (null = jogo não achado lá)
export async function coverage365(m: MatchRef): Promise<Coverage | null> {
  const g = await find(m);
  if (!g?.competitionId) return null;
  const j = await get(`${BASE}/games/results/?${QS}&competitions=${g.competitionId}`);
  const last = ((j?.games ?? []) as G365[]).filter((x) => x.statusGroup === 4)
    .sort((x, y) => Date.parse(y.startTime) - Date.parse(x.startTime)).slice(0, 5);
  if (last.length < 3) return { corners: false, cards: false, shots: false };
  const st = await Promise.all(last.map((x) => get(`${BASE}/game/stats/?${QS}&games=${x.id}`)
    .then((r) => parse(r, x.homeCompetitor.id, x.awayCompetitor.id)).catch(() => null)));
  const ok = (k: keyof Stats) => st.filter((x) => x?.[k]).length >= last.length - 1;
  return { corners: ok("corners"), cards: ok("cards"), shots: ok("shots") && ok("sot") };
}

export type Result365 = { id: number; done: boolean; void: boolean; home: number; away: number; ht: Pair | null };
type Stage = { id: number; homeCompetitorScore?: number; awayCompetitorScore?: number; isEnded?: boolean };
const VOID_365 = /postpon|cancel|abandon|adiad/i;
// resultado do jogo no 365Scores (casa, fora = ordem do nosso jogo); null = jogo não achado lá.
// done = encerrado com placar dos 90 min; void = adiado/cancelado/abandonado lá também
export async function result365(m: MatchRef): Promise<Result365 | null> {
  const g = await find(m);
  if (!g) return null;
  const straight = side(m, g);
  if (straight === null) return null;
  const j = await get(`${BASE}/game/?${QS}&gameId=${g.id}`);
  const d = j?.game as (G365 & { statusText?: string; stages?: Stage[]; homeCompetitor: C365 & { score?: number }; awayCompetitor: C365 & { score?: number } }) | undefined;
  if (!d || d.id !== g.id) return null;
  const st = (id: number) => d.stages?.find((s) => s.id === id && s.isEnded && (s.homeCompetitorScore ?? -1) >= 0 && (s.awayCompetitorScore ?? -1) >= 0);
  // 9 = fim dos 90 min (com prorrogação o "atual" inclui o tempo extra); 7 = intervalo
  const ft = st(9), half = st(7);
  // só o placar do fim dos 90 min vale: "Current" inclui prorrogação/pênaltis; Suspended/After Penalties sem estágio 9 encerrado não liquidam
  const h = ft?.homeCompetitorScore ?? -1, a = ft?.awayCompetitorScore ?? -1;
  const isVoid = VOID_365.test(d.statusText ?? "");
  const done = d.statusGroup === 4 && /^(ended|after (extra time|et|penalties))$/i.test(d.statusText ?? "") && h >= 0 && a >= 0;
  const ht = half ? { home: half.homeCompetitorScore!, away: half.awayCompetitorScore! } : null;
  const flip = (p: Pair | null) => (p && !straight ? { home: p.away, away: p.home } : p);
  return { id: g.id, done, void: isVoid, home: straight ? h : a, away: straight ? a : h, ht: flip(ht) };
}

export type TeamForm = { team_id: number; name: string; n: number; fouls_for: number | null; fouls_against: number | null; throw_for: number | null; throw_against: number | null };
// médias de faltas e laterais do time nos últimos 8 jogos encerrados com o dado no 365Scores (a favor e contra)
export async function teamForm365(id: number, name: string): Promise<TeamForm> {
  const j = await get(`${BASE}/games/results/?${QS}&competitors=${id}`);
  const last = ((j?.games ?? []) as G365[]).filter((x) => x.statusGroup === 4)
    .sort((x, y) => Date.parse(y.startTime) - Date.parse(x.startTime)).slice(0, 8);
  const st = await Promise.all(last.map((x) => get(`${BASE}/game/stats/?${QS}&games=${x.id}`)
    .then((r) => { const mine = x.homeCompetitor.id === id; const p = parse(r, x.homeCompetitor.id, x.awayCompetitor.id);
      const flip = (q: Pair | null) => (q ? (mine ? q : { home: q.away, away: q.home }) : null);
      return { fouls: flip(p.fouls), throwins: flip(p.throwins) }; }).catch(() => null)));
  const f = st.filter((x) => x?.fouls).map((x) => x!.fouls!), t = st.filter((x) => x?.throwins).map((x) => x!.throwins!);
  const avg = (a: Pair[], k: "home" | "away") => (a.length >= 4 ? a.reduce((s, x) => s + x[k], 0) / a.length : null);
  return { team_id: id, name, n: Math.min(f.length, t.length), fouls_for: avg(f, "home"), fouls_against: avg(f, "away"),
    throw_for: avg(t, "home"), throw_against: avg(t, "away") };
}
// times do jogo no 365Scores (casa, fora = ordem do nosso jogo)
export async function teams365(m: MatchRef): Promise<{ home: C365; away: C365 } | null> {
  const g = await find(m);
  if (!g) return null;
  const s = side(m, g);
  return s === null ? null : s ? { home: g.homeCompetitor, away: g.awayCompetitor } : { home: g.awayCompetitor, away: g.homeCompetitor };
}
