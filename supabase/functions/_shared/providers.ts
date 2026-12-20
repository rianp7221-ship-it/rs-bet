// Adaptadores de API de odds. Para trocar de API: implemente OddsProvider e registre em PROVIDERS,
// depois defina o secret ODDS_PROVIDER com o nome do adaptador (theoddsapi | apifootball | betsapi).

export type MatchOdds = { home: number | null; draw: number | null; away: number | null };
// mercados extras por jogo: { ou15|ou25|ou35: {over, under}, btts: {yes, no}, dc: {"1x", "12", "x2"}, dnb: {home, away} }
export type Markets = Record<string, Record<string, number>>;
export type FeedEvent = {
  id: string; league: string; sport: string; home: string; away: string;
  commence_time: string; odds: MatchOdds | null; markets?: Markets | null;
  home_logo?: string; away_logo?: string; league_logo?: string;
};
export type FeedScore = { id: string; home: number; away: number; completed: boolean; ht?: { home: number; away: number } | null; voided?: boolean };

// ao vivo em 1 chamada para todos os jogos (APIs com feed ao vivo)
export type LiveUpdate = {
  id: string; home: number | null; away: number | null; completed: boolean;
  regular?: boolean; // 90 min encerrados (prorrogação/pênaltis): home/away já são o placar final do tempo normal
  ht?: { home: number; away: number } | null; // placar do 1º tempo
  cancelled: boolean; // adiado ou cancelado: trava o mercado
  voided: boolean; // adiado, cancelado ou abandonado: anula as seleções (odd 1)
  period?: string | null; // status curto da fonte (1H, HT, 2H, ET, BT, P)
  odds: MatchOdds | null; markets?: Markets | null;
  home_logo?: string; away_logo?: string; league_logo?: string;
  minute?: number | null; // minuto de jogo
  suspended: string | null; // motivo de suspensão (lance perigoso, pênalti, mercado travado...)
  absent?: boolean; // jogo ausente do feed de odds ao vivo nesta leitura (snapshot parcial da fonte)
  starts_at?: string; // horário do jogo na fonte (muda quando o jogo é remarcado)
};

export interface OddsProvider {
  name: string;
  prefix: string; // external_id = `${prefix}${sport}:${id}`
  defaultSports: string;
  odds(sport: string): Promise<FeedEvent[]>;
  scores(sport: string, ids?: string[]): Promise<FeedScore[]>; // ids = jogos já iniciados dessa liga
  live?(ids: string[], idle?: Set<string>): Promise<LiveUpdate[]>; // idle = jogos sem bola rolando (podem ser consultados com menos frequência)
  corners?(id: string): Promise<{ home: number; away: number; cards: { home: number; away: number }; shots: { home: number; away: number }; sot: { home: number; away: number } } | null>; // escanteios, cartões e chutes finais
  remaining(): string | null;
  limit?(): number | null; // cota do plano (por dia ou por hora)
  info?(): string | null; // resumo da última busca (diagnóstico)
  cache?: { load(v: unknown): void; dump(): Record<string, unknown> | null }; // dados guardados entre execuções (settings.feed_cache)
  discover?(): Promise<string[]>; // todas as ligas com odds na fonte (além da lista fixa)
}

const SPORT_PT: Record<string, string> = {
  soccer: "Futebol", basketball: "Basquete", tennis: "Tênis", americanfootball: "Futebol Americano",
  baseball: "Beisebol", icehockey: "Hóquei", mma: "MMA", volleyball: "Vôlei",
};
export const sportPt = (key: string, fallback: string) => SPORT_PT[key.split("_")[0]] ?? fallback;

// ---------- The Odds API (the-odds-api.com) ----------
type ToaEvent = {
  id: string; sport_title: string; commence_time: string; home_team: string; away_team: string;
  completed?: boolean; scores?: { name: string; score: string }[] | null;
  bookmakers?: { markets: { key: string; outcomes: { name: string; price: number }[] }[] }[];
};

function theOddsApi(key: string): OddsProvider {
  const API = "https://api.the-odds-api.com/v4/sports";
  let left: string | null = null;
  const get = async (url: string): Promise<ToaEvent[]> => {
    const r = await fetch(url);
    left = r.headers.get("x-requests-remaining") ?? left;
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 120)}`);
    return await r.json();
  };
  const avg = (ev: ToaEvent, name: string) => {
    const p = (ev.bookmakers ?? []).flatMap((b) => b.markets.filter((m) => m.key === "h2h"))
      .flatMap((m) => m.outcomes.filter((o) => o.name === name).map((o) => o.price));
    if (!p.length) return null;
    const v = Math.round((p.reduce((a, b) => a + b, 0) / p.length) * 100) / 100;
    return v > 1 ? v : null;
  };
  return {
    name: "theoddsapi",
    prefix: "",
    defaultSports: "soccer_brazil_campeonato,soccer_epl,soccer_uefa_champs_league,soccer_spain_la_liga,basketball_nba",
    async odds(sport) {
      const evs = await get(`${API}/${sport}/odds?apiKey=${key}&regions=eu&markets=h2h&oddsFormat=decimal`);
      return evs.map((e) => {
        const odds = { home: avg(e, e.home_team), draw: avg(e, "Draw"), away: avg(e, e.away_team) };
        return {
          id: e.id, league: e.sport_title, sport: sportPt(sport, e.sport_title), home: e.home_team, away: e.away_team,
          commence_time: e.commence_time, odds: odds.home && odds.away ? odds : null,
        };
      });
    },
    async scores(sport) {
      const evs = await get(`${API}/${sport}/scores?apiKey=${key}&daysFrom=3`);
      return evs.flatMap((e) => {
        const h = Number(e.scores?.find((x) => x.name === e.home_team)?.score);
        const a = Number(e.scores?.find((x) => x.name === e.away_team)?.score);
        return e.scores && !Number.isNaN(h) && !Number.isNaN(a) ? [{ id: e.id, home: h, away: a, completed: !!e.completed }] : [];
      });
    },
    remaining: () => left,
  };
}

// ---------- API-Football (api-football.com / api-sports.io) ----------
// "sport" = id da liga (71 Brasileirão, 39 Premier, 2 Champions...). external_id = "af<liga>:<fixture>".
type AfFixture = {
  fixture: { id: number; date: string; status: { short: string; elapsed: number | null; extra?: number | null } };
  league: { id: number; name: string; country: string; logo?: string; flag?: string | null };
  teams: { home: { id?: number; name: string; logo?: string }; away: { id?: number; name: string; logo?: string } };
  goals: { home: number | null; away: number | null };
  score?: { fulltime?: { home: number | null; away: number | null }; halftime?: { home: number | null; away: number | null } };
  events?: { time: { elapsed: number; extra: number | null }; type: string; detail: string }[];
};
type AfBet = { id: number; name: string; values: { value: string; odd: string; suspended?: boolean }[] };
type AfOdds = { fixture: { id: number }; bookmakers?: { name?: string; bets: AfBet[] }[] };
// 1X2 de pré-jogo vem da Bet365 (referência do mercado); sem ela, média das casas
const AF_REF_BOOK = "Bet365";
type AfLiveOdds = {
  fixture: { id: number }; status?: { stopped?: boolean; blocked?: boolean; finished?: boolean }; update?: string; odds: AfBet[];
  teams?: { home?: { id?: number; goals?: number | null }; away?: { id?: number; goals?: number | null } };
};
type AfValue = AfBet["values"][number] & { handicap?: string | null };

const AF_DONE = ["FT", "AET", "PEN"];
// adiado também anula: a seleção vira odd 1 e o resto do bilhete segue
const AF_VOID = ["PST", "CANC", "ABD", "AWD", "WO"];
const AF_CANCEL = AF_VOID;
// as apostas valem só pelos 90 min: na prorrogação/pênaltis (em andamento ou encerrados) usa o placar do tempo normal
const AF_AFTER90 = ["ET", "BT", "P", "AET", "PEN"];
const afRegular = (f: AfFixture) =>
  AF_AFTER90.includes(f.fixture.status.short) && f.score?.fulltime?.home != null && f.score.fulltime.away != null;
const afGoals = (f: AfFixture) => (afRegular(f) ? f.score!.fulltime! : f.goals);
const afHt = (f: AfFixture) => {
  const h = f.score?.halftime;
  return h?.home != null && h.away != null ? { home: h.home, away: h.away } : null;
};
const AF_PAUSE: Record<string, string> = { SUSP: "Jogo paralisado", INT: "Jogo interrompido", BT: "Intervalo da prorrogação", P: "Disputa de pênaltis" };
const AF_1X2 = ["Match Winner", "Fulltime Result", "1x2"];
// a API chama Brasileirão e Itália de "Serie A"/"Serie B": nome único por liga
const AF_LEAGUE: Record<number, string> = {
  71: "Brazil Série A", 72: "Brazil Série B", 73: "Copa do Brasil", 135: "Serie A - Italy", 75: "Brazil Série C",
  94: "Primeira Liga Portugal", 88: "Eredivisie Holanda", 144: "Pro League Bélgica", 203: "Süper Lig Turquia", 179: "Premiership Escócia",
  40: "Championship Inglaterra", 141: "La Liga 2 Espanha", 136: "Serie B Itália", 79: "2. Bundesliga Alemanha", 62: "Ligue 2 França",
  207: "Super League Suíça", 218: "Bundesliga Áustria", 119: "Superliga Dinamarca", 103: "Eliteserien Noruega", 113: "Allsvenskan Suécia",
  106: "Ekstraklasa Polônia", 345: "Liga Tcheca", 197: "Super League Grécia", 210: "HNL Croácia", 283: "Liga I Romênia", 286: "Super Liga Sérvia",
  333: "Premier League Ucrânia", 128: "Liga Profesional Argentina", 253: "MLS EUA", 262: "Liga MX México", 239: "Primera A Colômbia",
  265: "Primera División Chile", 268: "Primera División Uruguai", 281: "Liga 1 Peru", 242: "Liga Pro Equador", 98: "J1 League Japão",
  292: "K League 1 Coreia do Sul", 307: "Saudi Pro League", 188: "A-League Austrália", 169: "Super League China", 305: "Stars League Catar",
  848: "UEFA Conference League", 45: "FA Cup Inglaterra", 48: "Copa da Liga Inglesa", 143: "Copa del Rey", 137: "Coppa Italia", 81: "DFB Pokal",
  66: "Coupe de France",
  89: "Eerste Divisie Holanda", 235: "Premier League Rússia", 204: "1. Lig Turquia", 145: "Challenger Pro League Bélgica", 80: "3. Liga Alemanha",
  95: "Liga Portugal 2", 180: "Championship Escócia", 208: "Challenge League Suíça", 120: "1ª Divisão Dinamarca", 104: "1ª Divisão Noruega",
  114: "Superettan Suécia", 107: "I Liga Polônia", 383: "Ligat Ha'Al Israel", 172: "First League Bulgária", 332: "Superliga Eslováquia",
  271: "NB I Hungria", 373: "PrvaLiga Eslovênia", 219: "2. Liga Áustria", 41: "League One Inglaterra", 42: "League Two Inglaterra",
  43: "National League Inglaterra", 494: "Super League 2 Grécia", 237: "Copa da Rússia", 121: "Copa da Dinamarca", 5: "UEFA Nations League",
  10: "Amistosos Internacionais", 17: "AFC Champions League Elite", 99: "J2 League Japão", 293: "K League 2 Coreia do Sul", 290: "Pro League Irã",
  301: "Pro League Emirados", 274: "Liga 1 Indonésia", 323: "Indian Super League", 296: "Thai League 1 Tailândia", 129: "Primera Nacional Argentina",
  131: "Primera B Argentina", 240: "Primera B Colômbia", 162: "Primera División Costa Rica", 252: "Primera División Paraguai", 299: "Primera División Venezuela",
  344: "Primera División Bolívia", 255: "USL Championship EUA", 234: "Liga Nacional Honduras", 339: "Liga Nacional Guatemala", 241: "Copa Colômbia",
  267: "Copa Chile",
};
// principais ligas e copas da Europa, Américas, Ásia e Oceania (nomes em AF_LEAGUE); as outras com odds entram pelo discover()
const AF_DEFAULT = "71,72,73,13,11,39,140,135,78,61,2,3,848,75,94,88,144,203,179,40,141,136,79,62,207,218,119,103,113,106,345,197,210,283,286,333," +
      "128,253,262,239,265,268,281,242,98,292,307,188,169,305,45,48,143,137,81,66," +
      "89,235,204,145,80,95,180,208,120,104,114,107,383,172,332,271,373,219,41,42,43,494,237,121,5,10,17,99,293,290,301,274,323,296,129,131,240,162,252,299,344,255,234,339,241,267";
const AF_BASE = new Set(AF_DEFAULT.split(","));
// liga fora da lista: nome + país em português, pra não confundir "Premier League" do Egito com a da Inglaterra
const AF_UK: Record<string, string> = { "gb-eng": "Inglaterra", "gb-sct": "Escócia", "gb-wls": "País de Gales", "gb-nir": "Irlanda do Norte" };
const ptRegion = new Intl.DisplayNames(["pt-BR"], { type: "region" });
const afCountry = (l: AfFixture["league"]) => {
  const c = l.flag?.match(/flags\/([a-z-]+)\.svg/)?.[1];
  if (c && AF_UK[c]) return AF_UK[c];
  try { if (c?.length === 2) return ptRegion.of(c.toUpperCase()) ?? l.country; } catch { /* código desconhecido */ }
  return l.country;
};
export const afName = (l: AfFixture["league"]) =>
  AF_LEAGUE[l.id] ?? (AF_BASE.has(String(l.id)) || !l.country || l.country === "World" ? l.name : `${l.name} ${afCountry(l)}`);
// mercados extras: nomes do pré-jogo (/odds) e do ao vivo (/odds/live)
const AF_OU = ["Goals Over/Under", "Match Goals"];
const AF_BTTS = ["Both Teams Score", "Both Teams to Score"];
const AF_DC = ["Double Chance"];
const AF_DNB = ["Draw No Bet", "Home/Away"];
const AF_CO = ["Corners Over Under", "Total Corners", "Asian Corners"];
const AF_C1X2 = ["Corners 1x2"];
const AF_KO = ["Cards Over/Under", "Total Cards"];
// chutes (s) e chutes no gol (t): total mais/menos e 1X2
const AF_SO = ["Total Shots"], AF_TO = ["Total ShotOnGoal", "Total shots on goal"];
const AF_S1X2 = ["Shots.1x2"], AF_T1X2 = ["ShotOnTarget 1x2", "1x2 shots on goal"];
// mais opções dentro dos mercados: 1º tempo, ambas por tempo e totais por time
const AF_HT1X2 = ["First Half Winner", "1x2 (1st Half)"];
const AF_BTTS1 = ["Both Teams Score - First Half", "Both Teams To Score (1st Half)"];
const AF_BTTS2 = ["Both Teams To Score - Second Half", "Both Teams To Score (2nd Half)"];
const AF_EG = ["Exact Goals Number"];
const AF_CS = ["Exact Score", "Correct Score"];
const AF_OUX: [string[], string, number, number][] = [
  [["Goals Over/Under First Half", "Over/Under (1st Half)"], "hto", 0.5, 3.5],
  [["Total - Home", "Home Team Goals"], "gh", 0.5, 4.5], [["Total - Away", "Away Team Goals"], "ga", 0.5, 4.5],
  [["Home Corners Over/Under"], "ch", 0.5, 9.5], [["Away Corners Over/Under"], "ca", 0.5, 9.5],
  [["Home Team Total Cards"], "kh", 0.5, 5.5], [["Away Team Total Cards"], "ka", 0.5, 5.5],
  [["Home Total Shots", "Home Player Shots Total"], "sh", 3.5, 30.5], [["Away Total Shots", "Away Player Shots Total"], "sa", 3.5, 30.5],
];
const AF_C1X2_PICK: Record<string, string> = { Home: "home", "1": "home", Draw: "draw", X: "draw", Away: "away", "2": "away" };
const AF_DC_PICK: Record<string, string> = {
  "Home/Draw": "1x", "Home or Draw": "1x", "Home/Away": "12", "Home or Away": "12", "Draw/Away": "x2", "Away or Draw": "x2",
};

function apiFootball(key: string): OddsProvider {
  const API = "https://v3.football.api-sports.io";
  let left: string | null = null, daily: number | null = null;
  // temporada atual de cada liga, guardada por 1 dia entre execuções (economiza 1 consulta por liga a cada rodada)
  const SEASON_TTL = 86400_000;
  const seasons = new Map<string, { y: number; at: number }>();
  let seasonsChanged = false, found: { ids: string[]; at: number } | null = null;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  // limite por minuto do plano (Ultra: 450): espera e tenta de novo em vez de perder a liga
  const get = async <T>(path: string, tries = 4): Promise<{ response: T[]; paging?: { current: number; total: number } }> => {
    const r = await fetch(`${API}${path}`, { headers: { "x-apisports-key": key } });
    left = r.headers.get("x-ratelimit-requests-remaining") ?? left;
    daily = Number(r.headers.get("x-ratelimit-requests-limit")) || daily;
    const perMin = Number(r.headers.get("x-ratelimit-remaining"));
    if (r.status === 429 && tries > 1) { await sleep(8000); return get(path, tries - 1); }
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 120)}`);
    const j = await r.json();
    const errs = j.errors && (Array.isArray(j.errors) ? j.errors : Object.values(j.errors));
    if (errs?.length && /too many requests/i.test(String(errs[0])) && tries > 1) { await sleep(8000); return get(path, tries - 1); }
    if (errs?.length) throw new Error(String(errs[0]));
    if (perMin >= 0 && perMin < 30) await sleep(3000);
    return j;
  };
  const num = (s?: string) => { const v = Math.round(Number(s) * 100) / 100; return v > 1 ? v : null; };
  const pick = (bets: AfBet[]) => {
    const vals = bets.filter((b) => AF_1X2.includes(b.name)).flatMap((b) => b.values);
    const avg = (name: string) => {
      const p = vals.filter((v) => v.value === name && !v.suspended).map((v) => num(v.odd)).filter((x): x is number => !!x);
      return p.length ? Math.round((p.reduce((a, b) => a + b, 0) / p.length) * 100) / 100 : null;
    };
    const o = { home: avg("Home"), draw: avg("Draw"), away: avg("Away") };
    return o.home && o.away ? o : null;
  };
  // média entre as casas por seleção; mercado com alguma seleção suspensa ou faltando fica de fora
  const extra = (bets: AfBet[]): Markets | null => {
    const acc = new Map<string, number[]>();
    const add = (mk: string, k: string, v: AfValue) => {
      const x = num(v.odd);
      if (v.suspended || !x) return;
      acc.set(`${mk}.${k}`, [...(acc.get(`${mk}.${k}`) ?? []), x]);
    };
    for (const b of bets) {
      for (const v of b.values as AfValue[]) {
        if (AF_OU.includes(b.name)) {
          const m = /^(Over|Under)\s*([\d.]+)?$/.exec(v.value);
          const line = Number(m?.[2] ?? v.handicap);
          if (m && line >= 0.5 && line <= 5.5 && line % 1 === 0.5) add(`ou${String(line * 10).padStart(2, "0")}`, m[1].toLowerCase(), v);
        } else if (AF_BTTS.includes(b.name) && /^(Yes|No)$/.test(v.value)) add("btts", v.value.toLowerCase(), v);
        else if (AF_DC.includes(b.name) && AF_DC_PICK[v.value]) add("dc", AF_DC_PICK[v.value], v);
        else if (AF_DNB.includes(b.name) && /^(Home|Away)$/.test(v.value)) add("dnb", v.value.toLowerCase(), v);
        else if (AF_CO.includes(b.name)) {
          const m = /^(Over|Under)\s*([\d.]+)?$/.exec(v.value);
          const line = Number(m?.[2] ?? v.handicap);
          if (m && line >= 6.5 && line <= 13.5 && line % 1 === 0.5) add(`co${line * 10}`, m[1].toLowerCase(), v);
        } else if (AF_C1X2.includes(b.name) && AF_C1X2_PICK[v.value]) add("c1x2", AF_C1X2_PICK[v.value], v);
        else if (AF_KO.includes(b.name)) {
          const m = /^(Over|Under)\s*([\d.]+)?$/.exec(v.value);
          const line = Number(m?.[2] ?? v.handicap);
          if (m && line >= 0.5 && line <= 9.5 && line % 1 === 0.5) add(`k${line * 10}`, m[1].toLowerCase(), v);
        } else if (AF_SO.includes(b.name) || AF_TO.includes(b.name)) {
          const t = AF_TO.includes(b.name), m = /^(Over|Under)\s*([\d.]+)?$/.exec(v.value);
          const line = Number(m?.[2] ?? v.handicap);
          if (m && line % 1 === 0.5 && (t ? line >= 3.5 && line <= 20.5 : line >= 10.5 && line <= 45.5)) add(`${t ? "t" : "s"}${line * 10}`, m[1].toLowerCase(), v);
        } else if (AF_S1X2.includes(b.name) && AF_C1X2_PICK[v.value]) add("s1x2", AF_C1X2_PICK[v.value], v);
        else if (AF_T1X2.includes(b.name) && AF_C1X2_PICK[v.value]) add("t1x2", AF_C1X2_PICK[v.value], v);
        else if (AF_HT1X2.includes(b.name) && AF_C1X2_PICK[v.value]) add("ht1x2", AF_C1X2_PICK[v.value], v);
        else if (AF_BTTS1.includes(b.name) && /^(Yes|No)$/.test(v.value)) add("btts1", v.value.toLowerCase(), v);
        else if (AF_BTTS2.includes(b.name) && /^(Yes|No)$/.test(v.value)) add("btts2", v.value.toLowerCase(), v);
        else if (AF_EG.includes(b.name)) { if (/^[0-6]$/.test(String(v.value))) add("eg", `g${v.value}`, v); }
        else if (AF_CS.includes(b.name)) { const m = /^([0-6]):([0-6])$/.exec(String(v.value)); if (m) add("cs", `s${m[1]}${m[2]}`, v); }
        else {
          const x = AF_OUX.find(([n]) => n.includes(b.name));
          const m = x && /^(Over|Under)\s*([\d.]+)?$/.exec(v.value);
          const line = Number(m?.[2] ?? v.handicap);
          if (x && m && line >= x[2] && line <= x[3] && line % 1 === 0.5) add(`${x[1]}${String(line * 10).padStart(2, "0")}`, m[1].toLowerCase(), v);
        }
      }
    }
    const need: Record<string, string[]> = {
      ou15: ["over", "under"], ou25: ["over", "under"], ou35: ["over", "under"], btts: ["yes", "no"], dc: ["1x", "12", "x2"], dnb: ["home", "away"],
    };
    need.c1x2 = need.s1x2 = need.t1x2 = need.ht1x2 = ["home", "draw", "away"];
    need.btts1 = need.btts2 = ["yes", "no"];
    for (const k of acc.keys()) if (/^(co|k|s|t|ou|hto|gh|ga|ch|ca|kh|ka|sh|sa)\d+$/.test(k.split(".")[0])) need[k.split(".")[0]] = ["over", "under"];
    // gols exatos: 0 a 5 em todas as casas; 6 só onde a casa tem "exatamente 6"
    if ([0, 1, 2, 3, 4, 5].every((n) => acc.has(`eg.g${n}`))) need.eg = [0, 1, 2, 3, 4, 5, 6].map((n) => `g${n}`).filter((k) => acc.has(`eg.${k}`));
    // placar exato: precisa dos placares até 2x2; os demais (até 6 gols por time) entram se a casa tiver
    const CS_BASE = ["s00", "s10", "s01", "s11", "s20", "s02", "s21", "s12", "s22"];
    if (CS_BASE.every((k) => acc.has(`cs.${k}`))) need.cs = [...acc.keys()].filter((k) => k.startsWith("cs.")).map((k) => k.slice(3));
    const out: Markets = {};
    for (const [mk, ks] of Object.entries(need)) {
      if (!ks.every((k) => acc.has(`${mk}.${k}`))) continue;
      out[mk] = Object.fromEntries(ks.map((k) => {
        const p = acc.get(`${mk}.${k}`)!;
        return [k, Math.round((p.reduce((a, b) => a + b, 0) / p.length) * 100) / 100];
      }));
    }
    return Object.keys(out).length ? out : null;
  };
  const season = async (league: string) => {
    const c = seasons.get(league);
    if (c && Date.now() - c.at < SEASON_TTL) return c.y;
    const { response } = await get<{ seasons: { year: number; current: boolean }[] }>(`/leagues?id=${league}&current=true`);
    const y = response[0]?.seasons.find((s) => s.current)?.year;
    if (!y) throw new Error(`liga ${league} sem temporada atual`);
    seasons.set(league, { y, at: Date.now() });
    seasonsChanged = true;
    return y;
  };
  const day = (d: number) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);
  return {
    name: "apifootball",
    prefix: "af",
    defaultSports: AF_DEFAULT,
    // /odds/mapping: todos os jogos com odds (liga + temporada); a lista de ligas fica guardada por 1 h
    async discover() {
      if (found && Date.now() - found.at < 3600_000) return found.ids;
      const ids = new Set<string>();
      for (let page = 1, total = 1; page <= total && page <= 40; page++) {
        const r = await get<{ league: { id: number; season: number } }>(`/odds/mapping?page=${page}`);
        total = r.paging?.total ?? 1;
        for (const { league } of r.response) {
          const k = String(league.id);
          ids.add(k);
          const c = seasons.get(k);
          if (league.season && (!c || c.y !== league.season)) { seasons.set(k, { y: league.season, at: Date.now() }); seasonsChanged = true; }
        }
      }
      found = { ids: [...ids], at: Date.now() };
      seasonsChanged = true;
      return found.ids;
    },
    async odds(league) {
      const y = await season(league);
      const { response: fx } = await get<AfFixture>(`/fixtures?league=${league}&season=${y}&from=${day(0)}&to=${day(7)}&timezone=UTC`);
      const open = fx.filter((f) => !AF_DONE.includes(f.fixture.status.short) && !AF_CANCEL.includes(f.fixture.status.short));
      if (!open.length) return [];
      const prices = new Map<number, AfBet[]>(), ref = new Map<number, AfBet[]>();
      for (let page = 1, total = 1; page <= total && page <= 10; page++) {
        const r = await get<AfOdds>(`/odds?league=${league}&season=${y}&page=${page}`);
        total = r.paging?.total ?? 1;
        for (const o of r.response) {
          prices.set(o.fixture.id, (o.bookmakers ?? []).flatMap((b) => b.bets));
          ref.set(o.fixture.id, (o.bookmakers ?? []).find((b) => b.name === AF_REF_BOOK)?.bets ?? []);
        }
      }
      return open.map((f) => ({
        id: String(f.fixture.id), league: afName(f.league), sport: "Futebol", home: f.teams.home.name, away: f.teams.away.name,
        commence_time: f.fixture.date, odds: pick(ref.get(f.fixture.id) ?? []) ?? pick(prices.get(f.fixture.id) ?? []), markets: { ...extra(prices.get(f.fixture.id) ?? []), ...extra(ref.get(f.fixture.id) ?? []) },
        home_logo: f.teams.home.logo, away_logo: f.teams.away.logo, league_logo: f.league.logo,
      }));
    },
    async scores(league) {
      const y = await season(league);
      const { response } = await get<AfFixture>(`/fixtures?league=${league}&season=${y}&from=${day(-3)}&to=${day(0)}&timezone=UTC`);
      return response.map((f) => ({ f, g: afGoals(f), v: AF_VOID.includes(f.fixture.status.short) }))
        .filter(({ g, v }) => v || (g.home != null && g.away != null)).map(({ f, g, v }) => ({
          id: String(f.fixture.id), home: g.home ?? 0, away: g.away ?? 0, completed: AF_DONE.includes(f.fixture.status.short), ht: afHt(f), voided: v,
        }));
    },
    async live(ids, idle) {
      const out: LiveUpdate[] = [];
      if (!ids.length) return out;
      // 1 consulta traz todos os jogos em andamento; por id só os que não estão nela (acabaram, adiados, atrasados)
      const want = new Set(ids);
      const fixtures = (await get<AfFixture>(`/fixtures?live=all`)).response.filter((f) => want.delete(String(f.fixture.id)));
      const minuteTick = Math.floor(Date.now() / 10_000) % 6 === 0;
      const rest = [...want].filter((id) => minuteTick || !idle?.has(id));
      for (let i = 0; i < rest.length; i += 20) fixtures.push(...(await get<AfFixture>(`/fixtures?ids=${rest.slice(i, i + 20).join("-")}`)).response);
      const live = fixtures.some((f) => !AF_DONE.includes(f.fixture.status.short) && !AF_CANCEL.includes(f.fixture.status.short) && f.fixture.status.short !== "NS")
        ? new Map((await get<AfLiveOdds>(`/odds/live`)).response.map((o) => [o.fixture.id, o])) : new Map<number, AfLiveOdds>();
      for (const f of fixtures) {
        const st = f.fixture.status.short;
        const lo = live.get(f.fixture.id);
        const el = f.fixture.status.elapsed ?? 0;
        // lance importante (gol, pênalti, cartão vermelho, VAR): trava no minuto do lance e no seguinte; cartão amarelo não trava
        const red = (d: string) => d === "Red Card" || d === "Second Yellow card";
        // no intervalo o minuto para (ex.: 45+3): um gol no último minuto travaria o intervalo todo; ali vale só a trava do gol (GOAL_LOCK_MS)
        // lance recente = minuto do lance ou o anterior, no mesmo período: gol aos 45+3 não pode contar como 48' do 2º tempo
        const ex = f.fixture.status.extra ?? 0;
        const recent = (t: { elapsed: number; extra: number | null }) =>
          ex ? t.elapsed === el && (t.extra ?? 0) >= ex - 1 : t.extra ? t.elapsed >= el : t.elapsed >= el - 1;
        const hot = st === "HT" ? null : (f.events ?? []).find((e) => recent(e.time) &&
          (e.type === "Var" || e.type === "Goal" || red(e.detail) || /penalty/i.test(e.detail)));
        const hotWhy = !hot ? null : hot.type === "Var" ? "Revisão do VAR" : red(hot.detail) ? "Expulsão"
          : /penalty/i.test(hot.detail) ? "Pênalti" : "Gol";
        // o /odds/live costuma ficar 60–90 s sem "update" mesmo com o jogo normal: só odds paradas há mais de 3 min não servem para cashout
        const at = Date.parse(lo?.update ?? "");
        const stale = lo && at > 0 && Date.now() - at > 180_000 && !AF_DONE.includes(st) && st !== "HT" ? "Odds desatualizadas na fonte" : null;
        // no intervalo a fonte marca "stopped" (bola parada), mas segue com odds válidas: só "blocked" trava
        const locked = !!(lo?.status?.blocked || (lo?.status?.stopped && st !== "HT"));
        const g = afGoals(f);
        // odds de outro jogo/mando ou de outro placar (River 4 x 0 a 10,00): trava até a fonte corrigir
        const lt = lo?.teams, o1 = lo ? pick(lo.odds) : null;
        const wrong = !lo || AF_DONE.includes(st) ? null
          : (lt?.home?.id && lt.home.id !== f.teams.home.id) || (lt?.away?.id && lt.away.id !== f.teams.away.id) ? "Odds invertidas na fonte"
          : st !== "HT" && ((lt?.home?.goals != null && lt.home.goals !== f.goals.home) || (lt?.away?.goals != null && lt.away.goals !== f.goals.away)) ? "Placar desatualizado na fonte"
          : o1?.home && o1.away && g.home != null && g.away != null && ((g.home > g.away && o1.home > o1.away) || (g.away > g.home && o1.away > o1.home)) ? "Odds invertidas na fonte"
          : null;
        const suspended = AF_PAUSE[st] ?? (locked ? "Mercado travado na fonte" : hotWhy ?? wrong ?? stale);
        out.push({
          id: String(f.fixture.id), home: g.home, away: g.away, ht: afHt(f),
          home_logo: f.teams.home.logo, away_logo: f.teams.away.logo, league_logo: f.league.logo,
          completed: AF_DONE.includes(st), regular: afRegular(f), cancelled: AF_CANCEL.includes(st), voided: AF_VOID.includes(st),
          odds: lo && !wrong ? o1 : null, markets: lo && !locked && !wrong ? extra(lo.odds) : null,
          minute: f.fixture.status.elapsed != null ? f.fixture.status.elapsed + (f.fixture.status.extra ?? 0) : null, suspended, period: st,
          absent: !lo, starts_at: f.fixture.date,
        });
      }
      return out;
    },
    // escanteios finais (null quando a liga não tem estatísticas)
    async corners(id) {
      const { response } = await get<{ statistics: { type: string; value: number | string | null }[] }>(`/fixtures/statistics?fixture=${id}`);
      if (response.length < 2 || !response.every((t) => t.statistics?.length)) return null;
      const stat = (t: { statistics: { type: string; value: number | string | null }[] }, type: string) => Number(t.statistics.find((s) => s.type === type)?.value ?? 0) || 0;
      const [home, away] = response.map((t) => stat(t, "Corner Kicks"));
      const [ch, ca] = response.map((t) => stat(t, "Yellow Cards") + stat(t, "Red Cards"));
      const [sh, sa] = response.map((t) => stat(t, "Total Shots"));
      const [th, ta] = response.map((t) => stat(t, "Shots on Goal"));
      return { home, away, cards: { home: ch, away: ca }, shots: { home: sh, away: sa }, sot: { home: th, away: ta } };
    },
    remaining: () => left,
    limit: () => daily,
    cache: {
      load(v) {
        const c = v as { seasons?: Record<string, [number, number]>; leagues?: { ids: string[]; at: number } } | null;
        for (const [k, [y, at]] of Object.entries(c?.seasons ?? {})) if (!seasons.has(k) && y > 0) seasons.set(k, { y, at });
        if (c?.leagues?.ids?.length && !found) found = c.leagues;
      },
      dump: () => seasonsChanged ? { seasons: Object.fromEntries([...seasons].map(([k, c]) => [k, [c.y, c.at]])), ...(found ? { leagues: found } : {}) } : null,
    },
  };
}

// ---------- BetsAPI (betsapi.com) — feed Betfair Sportsbook ----------
// "sport" = competitionId da Betfair (13 Brasileirão, 10932509 Premier, 228 Champions...). external_id = "bf<liga>:<eventId>".
// Odds e mercado travado vêm do /betfair/sb/event; placar e status oficial do /betfair/result (até 10 jogos por chamada).
type BfListEv = { id: string; time: string; league: { id: string; name: string }; home: { name: string }; away: { name: string } };
type BfRunner = { selectionId: number; runnerStatus: string; runnerOrder: number; winRunnerOdds?: { trueOdds?: { decimalOdds?: { decimalOdds?: number } } } };
type BfMarket = { marketStatus: string; runnerDetails?: BfRunner[]; market: { marketType: string; runners?: { selectionId: number; sortPriority: number; runnerName?: string }[] } };
type BfEvent = {
  event: { eventId: number }; markets?: BfMarket[];
  markets_updated_at?: string | number;
  timeline?: { status?: string; timeElapsed?: number; score?: { home?: { score?: string }; away?: { score?: string } }; updateDetails?: { type: string; updateTime: string }[] } | null;
};
type BfResult = { time_status: string; ss: string | null; scores?: Record<string, { home: string; away: string }> };

// time_status: 0 não começou, 1 ao vivo, 3 encerrado, 4 adiado, 5 cancelado, 6 W.O., 7 interrompido, 8 abandonado, 99 removido
// adiado também anula: a seleção vira odd 1 e o resto do bilhete segue
const BF_VOID = ["4", "5", "6", "8", "99"];
const BF_CANCEL = BF_VOID;
const BF_PAUSE: Record<string, string> = { "7": "Jogo interrompido" };
// lance que mexe no jogo nos últimos 2 min
const BF_HOT: [RegExp, string][] = [[/red/i, "Expulsão"], [/penalt/i, "Pênalti"], [/var/i, "Revisão do VAR"], [/^goal$/i, "Gol"]];

function betsApi(token: string): OddsProvider {
  const API = "https://api.b365api.com/v1/betfair";
  // a API oscila (502/504, 1–40 s por chamada): tempo limite por chamada, novas tentativas e prazo total por execução
  const started = Date.now(), deadline = started + 80_000;
  let info: string | null = null;
  let left: string | null = null, cap: number | null = null;
  const get = async <T>(path: string): Promise<{ results: T[]; pager?: { page: number; per_page: number; total: number } }> => {
    for (let i = 0; ; i++) {
      let err = "";
      try {
        const r = await fetch(`${API}${path}${path.includes("?") ? "&" : "?"}token=${token}`, { signal: AbortSignal.timeout(25_000) });
        left = r.headers.get("x-ratelimit-remaining") ?? left;
        cap = Number(r.headers.get("x-ratelimit-limit")) || cap;
        const j = await r.json().catch(() => null);
        if (r.ok && j?.success === 1) return j;
        err = `${r.status} ${j?.error ?? ""} ${j?.error_detail ?? ""}`.trim();
        if (r.status < 500 && j) throw new Error(err);
      } catch (e) {
        if (!err && (e as Error).name !== "TimeoutError" && (e as Error).name !== "TypeError") throw e;
        err ||= (e as Error).message;
      }
      if (i >= 2 || Date.now() > deadline) throw new Error(err);
      await new Promise((ok) => setTimeout(ok, 1000));
    }
  };
  // n chamadas em paralelo; o que passar do prazo fica sem resposta (undefined)
  const pool = async <I, O>(items: I[], n: number, fn: (x: I) => Promise<O>) => {
    const out: (O | undefined)[] = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length && Date.now() < deadline) {
        const i = next++;
        out[i] = await fn(items[i]).catch(() => undefined);
      }
    }));
    return out;
  };
  const list = async (kind: "inplay" | "upcoming", until: number) => {
    const first = await get<BfListEv>(`/sb/${kind}?sport_id=1&page=1`);
    const out = [...first.results];
    const pages = Math.min(30, Math.ceil((first.pager?.total ?? 0) / (first.pager?.per_page || 50)));
    // a lista vem em ordem de horário: estima quantas páginas cobrem o período e busca todas em paralelo
    const span = Number(first.results.at(-1)?.time ?? 0) - Number(first.results[0]?.time ?? 0);
    const need = until === Infinity || span <= 0 ? pages : Math.min(pages, Math.ceil((until / 1000 - Number(first.results[0].time)) / span) + 2);
    const rest = await pool(Array.from({ length: Math.max(0, need - 1) }, (_, k) => k + 2), 10, (pg) => get<BfListEv>(`/sb/${kind}?sport_id=1&page=${pg}`));
    for (const r of rest) out.push(...(r?.results ?? []));
    return out;
  };
  const eventMap = (evs: (BfEvent | undefined)[]) => new Map(evs.filter((d): d is BfEvent => !!d).map((d) => [String(d.event.eventId), d]));
  // até 10 ids por chamada; se o lote falhar ou vier incompleto, busca um por um
  const batch = async <T>(path: string, ids: string[]) => {
    const parts = Array.from({ length: Math.ceil(ids.length / 10) }, (_, i) => ids.slice(i * 10, i * 10 + 10));
    const res = await pool(parts, 4, async (part) => {
      const r = await get<T>(`${path}?event_id=${part.join(",")}`).catch(() => null);
      if (r?.results.length === part.length) return r.results;
      return (await pool(part, 10, async (id) => (await get<T>(`${path}?event_id=${id}`)).results[0]));
    });
    return parts.flatMap((part, i) => res[i] ?? part.map(() => undefined));
  };
  // catálogo (ao vivo + próximos 7 dias) e odds pré-jogo de todas as ligas, uma vez por execução, jogos mais próximos primeiro
  let catalog: Promise<{ evs: BfListEv[]; details: Map<string, BfEvent> }> | null = null;
  const loadCatalog = async () => {
    const until = Date.now() + 7 * 86400_000;
    const leagues = new Set((Deno.env.get("ODDS_SPORTS") || "13,321319,89219,10932509,117,81,59,55,228,2005").split(",").map((x) => x.trim()));
    const [live, next] = await Promise.all([list("inplay", Infinity), list("upcoming", until)]);
    // jogos das próximas 3 h primeiro; o resto em ordem aleatória para cada execução cobrir jogos diferentes dentro do prazo
    const soon = Date.now() + 3 * 3600_000;
    const evs = [...live, ...next].filter((e) => leagues.has(e.league.id) && Number(e.time) * 1000 <= until)
      .map((e) => ({ e, k: Number(e.time) * 1000 <= soon ? Number(e.time) : 2e10 + Math.random() }))
      .sort((a, b) => a.k - b.k).map(({ e }) => e);
    // o /sb/event pré-jogo é lento em lote: 1 jogo por chamada, 10 em paralelo
    const details = eventMap(await pool(evs.map((e) => e.id), 10, async (id) => (await get<BfEvent>(`/sb/event?event_id=${id}`)).results[0]));
    info = `catálogo: ${evs.length} jogos, ${details.size} com mercados, ${Math.round((Date.now() - started) / 1000)} s`;
    return { evs, details };
  };
  const price = (r: BfRunner) => { const v = Math.round((r.winRunnerOdds?.trueOdds?.decimalOdds?.decimalOdds ?? 0) * 100) / 100; return v > 1 ? v : null; };
  const pick = (ev?: BfEvent) => {
    const m = ev?.markets?.find((x) => x.market.marketType === "MATCH_ODDS");
    if (!m) return { odds: null, locked: false };
    if (m.marketStatus !== "OPEN") return { odds: null, locked: true };
    const prio = new Map((m.market.runners ?? []).map((r) => [r.selectionId, r.sortPriority]));
    const rs = [...(m.runnerDetails ?? [])].sort((a, b) => (prio.get(a.selectionId) ?? a.runnerOrder) - (prio.get(b.selectionId) ?? b.runnerOrder));
    if (rs.length !== 3 || rs.some((r) => r.runnerStatus !== "ACTIVE")) return { odds: null, locked: true };
    const odds = { home: price(rs[0]), draw: price(rs[1]), away: price(rs[2]) };
    return { odds: odds.home && odds.away ? odds : null, locked: false };
  };
  const BF_MKT: Record<string, string> = {
    OVER_UNDER_15: "ou15", OVER_UNDER_25: "ou25", OVER_UNDER_35: "ou35", BOTH_TEAMS_TO_SCORE: "btts", DOUBLE_CHANCE: "dc", DRAW_NO_BET: "dnb",
  };
  // seleção pelo nome do runner (Over/Under, Yes/No, "X And Draw"); Empate Anula e a ordem das chances duplas pela sortPriority
  const sel = (mk: string, name: string, i: number, draws: number) =>
    mk === "btts" ? (/^yes/i.test(name) ? "yes" : "no")
    : mk === "dnb" ? (i === 0 ? "home" : "away")
    : mk === "dc" ? (!/draw/i.test(name) ? "12" : draws === 0 ? "1x" : "x2")
    : /^over/i.test(name) ? "over" : "under";
  const extra = (ev?: BfEvent): Markets | null => {
    const out: Markets = {};
    for (const m of ev?.markets ?? []) {
      const mk = BF_MKT[m.market.marketType];
      if (!mk || m.marketStatus !== "OPEN") continue;
      const info = new Map((m.market.runners ?? []).map((r) => [r.selectionId, r]));
      const rs = [...(m.runnerDetails ?? [])].sort((a, b) =>
        (info.get(a.selectionId)?.sortPriority ?? a.runnerOrder) - (info.get(b.selectionId)?.sortPriority ?? b.runnerOrder));
      if (rs.length !== (mk === "dc" ? 3 : 2) || rs.some((r) => r.runnerStatus !== "ACTIVE")) continue;
      const o: Record<string, number> = {};
      let draws = 0;
      rs.forEach((r, i) => {
        const name = info.get(r.selectionId)?.runnerName ?? "";
        const k = sel(mk, name, i, draws), v = price(r);
        if (mk === "dc" && /draw/i.test(name)) draws++;
        if (v) o[k] = v;
      });
      if (Object.keys(o).length === rs.length) out[mk] = o;
    }
    return Object.keys(out).length ? out : null;
  };
  // 1X2 vale pelos 90 min: scores["2"] é o placar do tempo normal; ss pode incluir prorrogação
  const goals = (r?: BfResult) => {
    const s = r?.scores?.["2"] ?? (r?.ss ? { home: r.ss.split("-")[0], away: r.ss.split("-")[1] } : null);
    const h = Number(s?.home), a = Number(s?.away);
    return s && Number.isFinite(h) && Number.isFinite(a) ? { home: h, away: a } : null;
  };
  return {
    name: "betsapi",
    prefix: "bf",
    // Brasileirão A/B, Copa do Brasil, Premier, La Liga, Serie A, Bundesliga, Ligue 1, Champions, Europa League
    defaultSports: "13,321319,89219,10932509,117,81,59,55,228,2005",
    async odds(league) {
      catalog ??= loadCatalog();
      const { evs, details } = await catalog;
      return evs.filter((e) => e.league.id === league).map((e) => ({
        id: e.id, league: e.league.name, sport: "Futebol", home: e.home.name, away: e.away.name,
        commence_time: new Date(Number(e.time) * 1000).toISOString(), odds: pick(details.get(e.id)).odds,
        markets: extra(details.get(e.id)),
      }));
    },
    async scores(_league, ids = []) {
      const res = await batch<BfResult>("/result", ids);
      return ids.flatMap((id, i) => {
        const g = goals(res[i]), v = BF_VOID.includes(res[i]?.time_status ?? "");
        return g || v ? [{ id, home: g?.home ?? 0, away: g?.away ?? 0, completed: res[i]!.time_status === "3", voided: v }] : [];
      });
    },
    async live(ids) {
      const byId = eventMap(await batch<BfEvent>("/sb/event", ids));
      // placar ao vivo vem do /sb/event; o /result (status oficial) só para jogo fora do ar ou que não está mais "IN_PLAY"
      const check = ids.filter((id) => byId.get(id)?.timeline?.status !== "IN_PLAY");
      const res = new Map((await batch<BfResult>("/result", check)).map((r, i) => [check[i], r]));
      const now = Date.now();
      return ids.map((id) => {
        const ev = byId.get(id), r = res.get(id), st = r?.time_status ?? "";
        const sc = ev?.timeline?.score;
        const g = goals(r) ?? (sc?.home?.score != null && sc.away?.score != null ? { home: Number(sc.home.score), away: Number(sc.away.score) } : null);
        const { odds, locked } = pick(ev);
        const recent = (ev?.timeline?.updateDetails ?? []).filter((u) => now - Date.parse(u.updateTime) < 120_000);
        const hot = BF_HOT.find(([re]) => recent.some((u) => re.test(u.type)))?.[1] ?? null;
        // em jogo, a Betfair reprecifica a cada poucos segundos: odds paradas há mais de 90 s não servem para cashout
        const at = Number(ev?.markets_updated_at) || Date.parse(String(ev?.markets_updated_at ?? ""));
        const stale = ev?.timeline?.status === "IN_PLAY" && at > 0 && now - (at < 1e12 ? at * 1000 : at) > 90_000 ? "Odds desatualizadas na fonte" : null;
        return {
          id, home: g?.home ?? null, away: g?.away ?? null,
          completed: st === "3", cancelled: BF_CANCEL.includes(st), voided: BF_VOID.includes(st),
          odds, markets: locked ? null : extra(ev), minute: ev?.timeline?.timeElapsed ?? null,
          suspended: BF_PAUSE[st] ?? (locked ? "Mercado travado na fonte" : hot ?? stale),
        };
      });
    },
    remaining: () => left,
    limit: () => cap,
    info: () => info,
  };
}

const PROVIDERS: Record<string, (key: string) => OddsProvider> = {
  theoddsapi: theOddsApi,
  apifootball: apiFootball,
  betsapi: betsApi,
};

// secret com a chave de cada API (o primeiro que existir)
const KEYS: Record<string, string[]> = {
  theoddsapi: ["ODDS_API_KEY"],
  apifootball: ["API_FOOTBALL_KEY", "ODDS_API_KEY"],
  betsapi: ["BETSAPI_TOKEN", "ODDS_API_KEY"],
};

export function getProvider(): OddsProvider {
  const name = (Deno.env.get("ODDS_PROVIDER") || "theoddsapi").toLowerCase();
  const make = PROVIDERS[name];
  if (!make) throw new Error(`ODDS_PROVIDER desconhecido: ${name}`);
  const key = KEYS[name].map((k) => Deno.env.get(k)).find(Boolean);
  if (!key) throw new Error(`Configure o secret ${KEYS[name][0]} no Supabase (Edge Functions → Secrets)`);
  return make(key);
}
