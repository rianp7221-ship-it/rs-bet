// =====================================================
//  sports.js — jogos, filtros, favoritos e bilhete de apostas
// =====================================================
(() => {
  const list = RS.$("#matches"), slipEl = RS.$("#slip"), box = RS.$("#slip-box");
  if (!list) return;
  // texto do botão enquanto uma aposta está em andamento; impede um segundo pedido
  // quando a lista é redesenhada durante a espera do ao vivo
  let placing = "";
  const PICK = { home: "1", draw: "X", away: "2" };
  const CODE = { home: "h", draw: "d", away: "a" }, UNCODE = { h: "home", d: "draw", a: "away" };
  const MK = {
    dc: ["Chance Dupla", { "1x": "1X", x2: "X2", "12": "12" }],
    ou25: ["Total de Gols 2,5", { over: "Mais de 2,5", under: "Menos de 2,5" }],
    ou05: ["Total de Gols 0,5", { over: "Mais de 0,5", under: "Menos de 0,5" }],
    ou45: ["Total de Gols 4,5", { over: "Mais de 4,5", under: "Menos de 4,5" }],
    ou55: ["Total de Gols 5,5", { over: "Mais de 5,5", under: "Menos de 5,5" }],
    btts: ["Ambas Marcam", { yes: "Sim", no: "Não" }],
    btts1: ["Ambas Marcam 1º Tempo", { yes: "Sim", no: "Não" }],
    btts2: ["Ambas Marcam 2º Tempo", { yes: "Sim", no: "Não" }],
    ht1x2: ["Resultado 1º Tempo", { home: "1", draw: "X", away: "2" }],
    dnb: ["Empate Anula", { home: "1", away: "2" }],
    ou15: ["Total de Gols 1,5", { over: "Mais de 1,5", under: "Menos de 1,5" }],
    ou35: ["Total de Gols 3,5", { over: "Mais de 3,5", under: "Menos de 3,5" }],
    c1x2: ["Escanteios 1X2", { home: "1", draw: "X", away: "2" }],
    s1x2: ["Chutes 1X2", { home: "1", draw: "X", away: "2" }],
    t1x2: ["Chutes no Gol 1X2", { home: "1", draw: "X", away: "2" }],
    eg: ["Gols Exatos", Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((n) => ["g" + n, `Exatamente ${n} ${n === 1 ? "gol" : "gols"}`]))],
    cs: ["Placar Exato", Object.fromEntries([0, 1, 2, 3, 4, 5, 6].flatMap((h) => [0, 1, 2, 3, 4, 5, 6].map((a) => [`s${h}${a}`, `${h} - ${a}`])))],
  };
  const coKeys = (m) => Object.keys(m?.markets || {}).filter((k) => /^co\d+$/.test(k)).sort((a, b) => a.slice(2) - b.slice(2));
  const coLine = (k) => (Number(k.slice(2)) / 10).toLocaleString("pt-BR");
  const PX = { hto: "Gols 1º Tempo", gh: "Gols Casa", ga: "Gols Fora", ch: "Escanteios Casa", ca: "Escanteios Fora", kh: "Cartões Casa", ka: "Cartões Fora", sh: "Chutes Casa", sa: "Chutes Fora", fo: "Faltas", th: "Laterais" };
  const pxName = (p, m) => (m ? PX[p].replace(/ Casa$/, ` ${m.home}`).replace(/ Fora$/, ` ${m.away}`) : PX[p]);
  const pxKeys = (m, p) => Object.keys(m?.markets || {}).filter((k) => k.startsWith(p) && /^\d+$/.test(k.slice(p.length))).sort((a, b) => a.slice(p.length) - b.slice(p.length));
  const pxLine = (k) => (Number(k.replace(/^[a-z]+/, "")) / 10).toLocaleString("pt-BR");
  const pxRows = (p) => (m) => pxKeys(m, p).map((k) => [[k, "over", mkDef(k)[1].over], [k, "under", mkDef(k)[1].under]]);
  const kKeys = (m) => Object.keys(m?.markets || {}).filter((k) => /^k\d+$/.test(k)).sort((a, b) => a.slice(1) - b.slice(1));
  const kLine = (k) => (Number(k.slice(1)) / 10).toLocaleString("pt-BR");
  // basquete: total de pontos (ou + linha x10 com 4+ dígitos) e handicap da casa (hcm35 = -3,5, hcp35 = +3,5)
  const hcLine = (k, s = 1) => { const v = (k[2] === "m" ? -1 : 1) * s * Number(k.slice(3)) / 10; return (v > 0 ? "+" : "") + v.toLocaleString("pt-BR"); };
  const ptKeys = (m) => Object.keys(m?.markets || {}).filter((k) => /^ou\d{4,}$/.test(k)).sort((a, b) => a.slice(2) - b.slice(2));
  const hcKeys = (m) => Object.keys(m?.markets || {}).filter((k) => /^hc[mp]\d+$/.test(k)).sort((a, b) => (a[2] === "m" ? -1 : 1) * a.slice(3) - (b[2] === "m" ? -1 : 1) * b.slice(3));
  const mkDef = (k, m) => MK[k] || (/^ou\d{4,}$/.test(k) ? [`Total de Pontos ${pxLine(k)}`, { over: `Mais de ${pxLine(k)}`, under: `Menos de ${pxLine(k)}` }]
    : /^hc[mp]\d+$/.test(k) ? [`Handicap ${hcLine(k)}`, { home: `Casa ${hcLine(k)}`, away: `Fora ${hcLine(k, -1)}` }]
    : /^co\d+$/.test(k) ? [`Escanteios ${coLine(k)}`, { over: `Mais de ${coLine(k)}`, under: `Menos de ${coLine(k)}` }]
    : /^k\d+$/.test(k) ? [`Cartões ${kLine(k)}`, { over: `Mais de ${kLine(k)}`, under: `Menos de ${kLine(k)}` }]
    : PX[k.replace(/\d+$/, "")] && /\d$/.test(k) ? [`${pxName(k.replace(/\d+$/, ""), m)} ${pxLine(k)}`, { over: `Mais de ${pxLine(k)}`, under: `Menos de ${pxLine(k)}` }]
    : /^[st]\d+$/.test(k) ? [`${k[0] === "s" ? "Chutes" : "Chutes no Gol"} ${kLine(k)}`, { over: `Mais de ${kLine(k)}`, under: `Menos de ${kLine(k)}` }] : [k, {}]);
  const stKeys = (m, p) => Object.keys(m?.markets || {}).filter((k) => k[0] === p && /^[st]\d+$/.test(k)).sort((a, b) => a.slice(1) - b.slice(1));
  // abas de mercados: setas e degradê nas pontas quando há mais abas para o lado
  const tabArrows = (tb) => {
    if (!tb) return;
    const w = tb.parentElement, x = tb.scrollLeft, max = tb.scrollWidth - tb.clientWidth;
    w.classList.toggle("has-l", x > 4);
    w.classList.toggle("has-r", x < max - 4);
  };
  document.addEventListener("scroll", (e) => { if (e.target.classList?.contains("mv-tabs")) tabArrows(e.target); }, true);
  addEventListener("resize", () => tabArrows(document.querySelector(".mv-tabs")));
  // Faltas/Laterais (odd do modelo do site): só antes do jogo
  const preOnly = (m, mk) => /^(fo|th)\d/.test(mk) && new Date(m?.starts_at) <= Date.now();
  // mesma conta do _sel_odd_base: vencedor do jogo inteiro; laterais 60% do lucro, Chutes no Gol 75%, o resto oddCutPct%
  let oddCutPct = 90;
  const oddCut = (mk, o) => {
    const f = mk === "1x2" || mk === "boost" ? 1 : /^th\d/.test(mk) ? 0.6 : /^t(1x2|\d+)$/.test(mk) ? 0.75 : Math.min(1, oddCutPct / 100);
    return f < 1 && o > 1 ? Math.max(1.01, Math.floor(Math.round((1 + (o - 1) * f) * 1e4) / 100) / 100) : o;
  };
  const oddRaw = (m, mk, pick) => mk === "bb" ? bbOdd(m, pick) : preOnly(m, mk) ? 0 : oddCut(mk, Number(mk === "1x2" ? m?.["odd_" + pick] : m?.markets?.[mk]?.[pick]) || 0);
  // odd turbinada do dia (boost_today): só no palpite escolhido, dentro do prazo e antes do jogo
  let boost = null;
  // mercado próprio "boost": mesma vitória do 1x2, com a odd turbinada e sem cash out; o 1x2 normal continua igual
  const boostOn = (m, pick) => !!boost && !!m && m.id === boost.match && pick === boost.pick
    && m.status === "open" && Date.now() >= new Date(boost.starts_at) && Date.now() < new Date(boost.ends_at) && new Date(m.starts_at) > Date.now();
  const boosted = (m, pick) => { const o = oddRaw(m, "1x2", pick); return o > 1 ? Math.round(o * (100 + Number(boost.pct))) / 100 : 0; };
  const oddOf = (m, mk, pick) => (mk === "boost" ? (boostOn(m, pick) ? boosted(m, pick) : 0) : oddRaw(m, mk, pick));
  // Criar Aposta: mesmo modelo do servidor (_bb_odd); o servidor recalcula a odd ao apostar
  // pernas de gols: Poisson do placar; escanteios/cartões/chutes: várias linhas da mesma estatística,
  // ligadas por um Poisson casa/fora (_bb_stat_q). Chutes e Chutes no Gol não combinam entre si.
  const GOAL_RE = /^(1x2|dc|dnb|btts|btts1|btts2|ht1x2|eg|cs|ou\d+|hto\d+|gh\d+|ga\d+)$/, HALF_RE = /^(ht1x2|btts1|btts2|hto\d+)$/, BB_MAX = 13;
  const bbFam = (mk) => /^(c1x2|co\d+|ch\d+|ca\d+)$/.test(mk) ? "c" : /^(k\d+|kh\d+|ka\d+)$/.test(mk) ? "k"
    : /^(s1x2|s\d+|sh\d+|sa\d+)$/.test(mk) ? "s" : /^(t1x2|t\d+)$/.test(mk) ? "t" : /^fo\d+$/.test(mk) ? "f" : /^th\d+$/.test(mk) ? "w" : null;
  const bbOk = (mk) => GOAL_RE.test(mk) || !!bbFam(mk);
  let bbMargin = 10;
  sb.rpc("bb_params").then(({ data }) => { if (data?.margin != null) bbMargin = Number(data.margin); if (data?.cut != null) oddCutPct = Number(data.cut); });
  const legsOf = (s) => (s ? (s.market === "bb" ? s.pick.split("|").map((l) => l.split(":")) : [[s.market, s.pick]]) : []);
  const ouL = (mk) => Number(mk.replace(/^[a-z]+/, "")) / 10;
  const legWon = (mk, p, h, a, h1 = 0, a1 = 0) => {
    if (mk === "1x2") return (h > a ? "home" : h < a ? "away" : "draw") === p;
    if (mk === "dnb") return h !== a && (h > a) === (p === "home");
    if (mk === "btts") return (h > 0 && a > 0) === (p === "yes");
    if (mk === "dc") return p === "1x" ? h >= a : p === "x2" ? h <= a : h !== a;
    if (mk === "eg") return h + a === Number(p.slice(1));
    if (mk === "cs") return h === Number(p[1]) && a === Number(p[2]);
    if (mk === "ht1x2") return (h1 > a1 ? "home" : h1 < a1 ? "away" : "draw") === p;
    if (mk === "btts1") return (h1 > 0 && a1 > 0) === (p === "yes");
    if (mk === "btts2") return (h - h1 > 0 && a - a1 > 0) === (p === "yes");
    if (/^hto\d+$/.test(mk)) return (h1 + a1 > ouL(mk)) === (p === "over");
    if (/^gh\d+$/.test(mk)) return (h > ouL(mk)) === (p === "over");
    if (/^ga\d+$/.test(mk)) return (a > ouL(mk)) === (p === "over");
    return (h + a > ouL(mk)) === (p === "over");
  };
  const pois = (l, n) => { const r = [Math.exp(-l)]; for (let i = 1; i <= n; i++) r.push((r[i - 1] * l) / i); return r; };
  // média de Poisson com P(X > linha) = p
  const poisInv = (line, p) => {
    let lo = 0.05, hi = 80;
    for (let k = 0; k < 40; k++) {
      const l = (lo + hi) / 2;
      let t = Math.exp(-l), c = t;
      for (let i = 1; i <= Math.floor(line); i++) { t = (t * l) / i; c += t; }
      if (1 - c < p) lo = l; else hi = l;
    }
    return (lo + hi) / 2;
  };
  const BB_AVG = { c: [5.3, 4.4], k: [2.1, 2.4], s: [13, 10.5], t: [4.6, 3.7], f: [4.6, 3.7], w: [4.6, 3.7] };
  function bbStatQ(f, legs) {
    if (legs.length === 1) return legs[0][2];
    const sc = legs.map(([mk]) => /1x2$/.test(mk) ? "x" : /^(ch|kh|sh)/.test(mk) ? "h" : /^(ca|ka|sa)/.test(mk) ? "a" : "t");
    // média tirada de todas as linhas do mesmo escopo (não depende da ordem das pernas)
    const sum = {}, cnt = {}, lam = {};
    legs.forEach(([mk, p, q], k) => {
      if (sc[k] === "x") return;
      sum[sc[k]] = (sum[sc[k]] || 0) + poisInv(ouL(mk), p === "over" ? q : 1 - q);
      cnt[sc[k]] = (cnt[sc[k]] || 0) + 1;
    });
    for (const k in sum) lam[k] = sum[k] / cnt[k];
    const [dh, da] = BB_AVG[f];
    let lh = lam.h, la = lam.a;
    if (lam.t != null) {
      if (lh != null && la != null) { const r = lam.t / (lh + la); lh *= r; la *= r; }
      else if (lh != null) la = Math.max(lam.t - lh, 0.05);
      else if (la != null) lh = Math.max(lam.t - la, 0.05);
      else { lh = (lam.t * dh) / (dh + da); la = (lam.t * da) / (dh + da); }
    }
    lh ??= dh; la ??= da;
    const nh = Math.ceil(lh + 6 * Math.sqrt(lh) + 5), na = Math.ceil(la + 6 * Math.sqrt(la) + 5);
    const ph = pois(lh, nh), pa = pois(la, na), pm = legs.map(() => 0);
    let pj = 0;
    for (let i = 0; i <= nh; i++) for (let j = 0; j <= na; j++) {
      const w = ph[i] * pa[j];
      let ok = true;
      legs.forEach(([mk, p], k) => {
        const c = sc[k] === "x" ? (i > j ? "home" : i < j ? "away" : "draw") === p
          : (sc[k] === "h" ? i : sc[k] === "a" ? j : i + j) > ouL(mk) === (p === "over");
        if (c) pm[k] += w; else ok = false;
      });
      if (ok) pj += w;
    }
    let q = pj;
    for (let k = 0; k < legs.length; k++) { if (pm[k] < 1e-9) return 0; q *= legs[k][2] / pm[k]; }
    return Math.min(q, ...legs.map((l) => l[2]));
  }
  const bbReady = (m) => !!m && m.status === "open" && m.bb_lh != null && new Date(m.starts_at) > new Date();
  function bbOdd(m, pick) {
    const legs = String(pick).split("|").map((l) => l.split(":"));
    if (!bbReady(m) || legs.length < 2 || legs.length > BB_MAX || new Set(legs.map((l) => l[0])).size !== legs.length) return 0;
    let prod = 1, pst = 1, half = false;
    const goal = [], st = { c: [], k: [], s: [], t: [], f: [], w: [] };
    for (const [mk, p] of legs) {
      const o = bbOk(mk) ? oddOf(m, mk, p) : 0;
      if (!(o > 1)) return 0;
      prod *= o;
      if (GOAL_RE.test(mk)) { goal.push([mk, p]); half ||= HALF_RE.test(mk); continue; }
      st[bbFam(mk)].push([mk, p, (1 / Number(m.markets?.[mk]?.[p])) / Object.values(m.markets?.[mk] || {}).filter((x) => x > 1).reduce((t, x) => t + 1 / x, 0)]);
    }
    if (st.s.length && st.t.length) return 0;
    for (const f in st) if (st[f].length) { const q = bbStatQ(f, st[f]); if (!(q > 0)) return 0; pst *= q; }
    // pr: todas as pernas de gols ganham; pv: Empate Anula devolvido e nenhuma perdeu (aposta devolvida)
    const dnb = goal.find(([mk]) => mk === "dnb"), rest = goal.filter(([mk]) => mk !== "dnb");
    const lh = Number(m.bb_lh), la = Number(m.bb_la);
    let pr = 0, pv = 0;
    const add = (h, a, h1, a1, w) => {
      if (!rest.every(([mk, p]) => legWon(mk, p, h, a, h1, a1))) return;
      if (dnb && h === a) pv += w; else if (!dnb || legWon("dnb", dnb[1], h, a)) pr += w;
    };
    if (!goal.length) pr = 1;
    else if (!half) {
      const ph = pois(lh, 10), pa = pois(la, 10);
      for (let h = 0; h <= 10; h++) for (let a = 0; a <= 10; a++) add(h, a, 0, 0, ph[h] * pa[a]);
    } else {
      const h1 = pois(0.45 * lh, 6), a1 = pois(0.45 * la, 6), h2 = pois(0.55 * lh, 6), a2 = pois(0.55 * la, 6);
      for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) for (let x = 0; x <= 6; x++) for (let y = 0; y <= 6; y++)
        add(i + x, j + y, i, j, h1[i] * a1[j] * h2[x] * a2[y]);
    }
    if (pv * pst >= 0.999) return 0;
    pr = (pr * pst) / (1 - pv * pst);
    if (pr < 0.002) return 0;
    const v = Math.round(Math.min(prod, (1 / pr) * (1 - bbMargin / 100)) * 100) / 100;
    return v >= 1.05 ? v : 0;
  }
  const bbOn = new Set();
  const extras = (m) => [...Object.keys(MK).filter((k) => m.markets?.[k]), ...coKeys(m), ...kKeys(m), ...stKeys(m, "s"), ...stKeys(m, "t"), ...Object.keys(PX).flatMap((p) => pxKeys(m, p))];
  let mvId = null, mvTab = "all";
  const mvClosed = new Set();
  const isSel = (id, mk, pick) => legsOf(slip.get(id)).some(([k, p]) => k === mk && p === pick);
  const ICON = { Futebol: "⚽", Basquete: "🏀", "Tênis": "🎾", "Vôlei": "🏐", "Futebol Americano": "🏈", Beisebol: "⚾", "Hóquei": "🏒", MMA: "🥊", "E-sports": "🎮" };
  const icon = (s) => ICON[s] || "🏅";
  const FLAGS = [[/portugal/i, "🇵🇹"], [/alemanha/i, "🇩🇪"], [/eua/i, "🇺🇸"], [/holanda/i, "🇳🇱"], [/bélgica/i, "🇧🇪"], [/turquia/i, "🇹🇷"], [/escócia/i, "🏴󠁧󠁢󠁳󠁣󠁴󠁿"],
    [/suíça/i, "🇨🇭"], [/áustria/i, "🇦🇹"], [/dinamarca/i, "🇩🇰"], [/noruega/i, "🇳🇴"], [/suécia/i, "🇸🇪"], [/polônia/i, "🇵🇱"],
    [/tcheca/i, "🇨🇿"], [/grécia/i, "🇬🇷"], [/croácia/i, "🇭🇷"], [/romênia/i, "🇷🇴"], [/sérvia/i, "🇷🇸"], [/ucrânia/i, "🇺🇦"],
    [/méxico/i, "🇲🇽"], [/colômbia/i, "🇨🇴"], [/chile/i, "🇨🇱"], [/uruguai/i, "🇺🇾"], [/peru/i, "🇵🇪"], [/equador/i, "🇪🇨"],
    [/japão/i, "🇯🇵"], [/coreia/i, "🇰🇷"], [/saudi/i, "🇸🇦"], [/austrália/i, "🇦🇺"], [/china/i, "🇨🇳"], [/catar/i, "🇶🇦"],
    [/copa del rey/i, "🇪🇸"], [/pokal/i, "🇩🇪"], [/coppa/i, "🇮🇹"], [/coupe/i, "🇫🇷"], [/inglesa|inglaterra/i, "🏴󠁧󠁢󠁥󠁮󠁧󠁿"],
    [/brazil|brasil|brasileir/i, "🇧🇷"], [/epl|premier|england|fa cup|championship/i, "🏴󠁧󠁢󠁥󠁮󠁧󠁿"], [/spain|la ?liga/i, "🇪🇸"],
    [/italy/i, "🇮🇹"], [/germany|bundesliga/i, "🇩🇪"], [/france|ligue 1/i, "🇫🇷"], [/portugal/i, "🇵🇹"], [/argentin/i, "🇦🇷"],
    [/nba|nfl|mlb|nhl|ncaa|usa|mls/i, "🇺🇸"], [/uefa|champions|europa|conference|euroleague/i, "🇪🇺"], [/libertadores|sudamericana|conmebol/i, "🌎"]];
  const flag = (l) => (FLAGS.find(([r]) => r.test(l)) || [null, "🌍"])[1];
  const LEAGUE_PT = { "Brazil Série A": "Brasileirão Série A", "Brazil Série B": "Brasileirão Série B", EPL: "Premier League",
    "UEFA Champions League": "Liga dos Campeões da UEFA", "UEFA Europa League": "Liga Europa da UEFA", "La Liga - Spain": "La Liga", "Serie A - Italy": "Serie A Itália",
    "Saudi Pro League": "Pro League Arábia Saudita" };
  const lname = (l) => LEAGUE_PT[l] || l;
  // ligas principais primeiro nas listas; o resto pela quantidade de jogos
  const TOP = ["Brazil Série A", "Brazil Série B", "Copa do Brasil", "CONMEBOL Libertadores", "CONMEBOL Sudamericana",
    "UEFA Champions League", "Premier League", "La Liga", "Serie A - Italy", "Bundesliga", "Ligue 1", "UEFA Europa League",
    "UEFA Conference League", "UEFA Nations League", "Primeira Liga Portugal", "Liga Profesional Argentina", "Copa del Rey", "FA Cup Inglaterra",
    "Championship Inglaterra", "2. Bundesliga Alemanha", "3. Liga Alemanha", "Eredivisie Holanda", "Eerste Divisie Holanda",
    "Liga MX México", "MLS EUA", "USL Championship EUA", "Saudi Pro League", "Süper Lig Turquia",
    "Super League Suíça", "Pro League Bélgica", "Premiership Escócia", "Allsvenskan Suécia", "Eliteserien Noruega",
    "Superliga Dinamarca", "HNL Croácia"];
  // id da liga na API-Football: logo no bucket logos, pra liga principal aparecer mesmo sem jogo
  const TOP_ID = {
    "UEFA Nations League": 5, "Brazil Série A": 71, "Brazil Série B": 72, "Copa do Brasil": 73, "CONMEBOL Libertadores": 13, "CONMEBOL Sudamericana": 11,
    "UEFA Champions League": 2, "Premier League": 39, "La Liga": 140, "Serie A - Italy": 135, Bundesliga: 78, "Ligue 1": 61,
    "UEFA Europa League": 3, "UEFA Conference League": 848, "Primeira Liga Portugal": 94, "Liga Profesional Argentina": 128,
    "Copa del Rey": 143, "FA Cup Inglaterra": 45, "Championship Inglaterra": 40, "2. Bundesliga Alemanha": 79,
    "3. Liga Alemanha": 80, "Eredivisie Holanda": 88, "Eerste Divisie Holanda": 89, "Liga MX México": 262, "MLS EUA": 253,
    "USL Championship EUA": 255, "Saudi Pro League": 307, "Süper Lig Turquia": 203, "Super League Suíça": 207,
    "Pro League Bélgica": 144, "Premiership Escócia": 179, "Allsvenskan Suécia": 113, "Eliteserien Noruega": 103,
    "Superliga Dinamarca": 119, "HNL Croácia": 210 };
  // card grande: só jogos de campeonatos grandes, os mais importantes primeiro
  const BIG = ["CONMEBOL Libertadores", "UEFA Champions League", "Brazil Série A", "Copa do Brasil", "Premier League", "EPL",
    "La Liga", "La Liga - Spain", "Serie A - Italy", "Bundesliga", "Ligue 1", "CONMEBOL Sudamericana", "UEFA Europa League",
    "Liga Profesional Argentina", "Primeira Liga Portugal", "UEFA Nations League", "Copa del Rey", "FA Cup Inglaterra",
    "UEFA Conference League", "Saudi Pro League", "MLS EUA"];
  const BIG_RE = /world cup|copa do mundo|mundial de clubes|eliminat|qualif|copa am[eé]rica|euro 20\d\d|recopa|supercopa do brasil/i;
  const bigRank = (l) => { const i = BIG.indexOf(l); return i >= 0 ? i : BIG_RE.test(l) ? 0 : -1; };
  // times famosos (nome sem acento, minúsculo): 3 = gigantes e seleções top, 2 = grandes
  const FAME = [[3, /^(se )?(flamengo|palmeiras|corinthians|sao paulo|santos|gremio|internacional|cruzeiro( mg)?|atletico[- ]?mg|atletico mineiro|botafogo( fr)?|fluminense|vasco da gama|real madrid|barcelona|manchester (city|united)|liverpool|arsenal|chelsea|bayern (munchen|munich)|paris saint germain|paris st-?g|psg|juventus|inter( milan)?|ac milan|brazil|brasil|argentina|france|spain|england|germany|portugal|italy|netherlands)$/],
    [2, /^(bahia|fortaleza( ec)?|athletico[- ]?pr|atletico paranaense|(red bull )?bragantino|sport recife|atletico madrid|tottenham( hotspur)?|newcastle|(borussia )?dortmund|napoli|(as )?roma|benfica|(fc )?porto|sporting (cp|lisbon)|boca juniors|river plate|ajax|psv|galatasaray|fenerbahce|al nassr|al hilal|inter miami|guadalajara chivas|club america|atletico nacional|penarol|belgium|croatia|uruguay|colombia|mexico|usa)$/]];
  const fame = (n) => { const t = String(n).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    return (FAME.find(([, r]) => r.test(t)) || [0])[0]; };
  // card grande: jogos dos próximos 4 dias com time famoso (se tiver pouco, 8 dias e campeonato grande); quanto mais perto, melhor
  function featPick(list) {
    const now = Date.now();
    const scored = (days, famous) => list.map((m) => { const f = fame(m.home) + fame(m.away);
      return { m, f, s: f + (bigRank(m.league) >= 0 ? 1 : 0), d: (new Date(m.starts_at) - now) / 864e5 }; })
      .filter((x) => (famous ? x.f > 0 : x.s > 0) && x.d < days).sort((a, b) => (b.s - 0.75 * b.d) - (a.s - 0.75 * a.d));
    let c = scored(4, true);
    if (c.length < 3) c = scored(8, false);
    const even = c.filter((x) => !(Math.min(Number(x.m.odd_home) || 9, Number(x.m.odd_away) || 9) < 1.15));
    if (even.length >= 3) c = even;
    const per = {}, pick = c.filter((x) => (per[x.m.league] = (per[x.m.league] || 0) + 1) <= 3).slice(0, 6);
    for (const x of c) if (pick.length < 6 && !pick.includes(x)) pick.push(x);
    return pick.map((x) => x.m).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  }
  const rank = (l) => { const i = TOP.indexOf(l); return i < 0 ? TOP.length : i; };
  const byTop = (a, b) => rank(a[0]) - rank(b[0]) || b[1].n - a[1].n;
  // escudo do time (API-Football); sem escudo, camisa com a cor do nome
  const safeUrl = (u) => (/^https:\/\/[\w.-]+\//.test(u || "") ? u : "");
  const badLogo = (window.RSbadLogo ||= new Set());
  const crest = (m, side) => { const u = safeUrl(m[side + "_logo"]);
    return u && !badLogo.has(u) ? `<img class="crest" src="${RS.esc(u)}" alt="" loading="lazy" onerror="window.RSbadLogo.add(this.getAttribute('src'));this.replaceWith(document.createRange().createContextualFragment(window.RSshirt(this.dataset.n)))" data-n="${RS.esc(m[side])}">` : shirt(m[side]); };
  const leagueLogo = (l) => { const m = matches.find((x) => x.league === l && x.league_logo);
    return m ? safeUrl(m.league_logo) : TOP_ID[l] ? `https://pscpcxleyysspvwkevpe.supabase.co/storage/v1/object/public/logos/${/\//.test(TOP_ID[l]) ? TOP_ID[l] : "leagues/" + TOP_ID[l]}.png` : ""; };
  const lico = (l) => { const u = leagueLogo(l); return u ? `<img class="lg-logo" src="${RS.esc(u)}" alt="" loading="lazy">` : flag(l); };
  window.RSshirt = (n) => shirt(n);
  function shirt(name) {
    let h = 0;
    for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `<svg class="shirt" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-.8 1.6-2.2 2.4-4 2.4S8.8 4.6 8 3z" fill="hsl(${h},55%,42%)"/></svg>`;
  }

  // apostas grátis do jogador (Minha conta → Bônus / roleta): escolhidas no bilhete
  let fbs = [], fbSel = null, fbNow = null;
  async function loadFb() {
    const u = await RS.user();
    const { data } = u ? await sb.from("user_rewards").select("id,amount,min_odd,expires_at").eq("user_id", u.id).eq("kind", "freebet")
      .eq("status", "disponivel").gt("expires_at", new Date().toISOString()).order("expires_at") : { data: [] };
    const same = JSON.stringify(data || []) === JSON.stringify(fbs);
    fbs = data || [];
    if (!fbs.some((f) => f.id === fbSel)) fbSel = null;
    if (!same || fbSel) renderSlip();
  }
  let poolMatches = new Set();
  let matches = [], sport = "Popular", view = "all", league = null, lt = "games", query = "", dayOff = 0, mode = "multi", stakeVal = localStorage.getItem("rs-def-stake") || "", sysK = 2;
  // Sistema: cada combinação de k seleções vira uma múltipla separada
  const MAXC = 40;
  const nCk = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return Math.round(r); };
  const kComb = (arr, k) => { const out = []; const go = (i, cur) => { if (cur.length === k) { out.push(cur); return; } for (let j = i; j < arr.length; j++) go(j + 1, [...cur, arr[j]]); }; go(0, []); return out; };
  const KNAME = { 2: "Duplas", 3: "Triplas", 4: "Quádruplas" };
  const slip = new Map(); // match_id -> { market, pick, odd, base }
  const favs = new Set(JSON.parse(localStorage.getItem("rs-favs") || "[]"));
  const live = (m) => m.status === "live";
  // ao vivo sem odds novas do feed ao vivo: cadeado (o servidor recusa igual)
  const staleLive = (m) => !!m.external_id && (m.status === "live" || new Date(m.starts_at) <= new Date())
    && (!m.odds_at || Date.now() - new Date(m.odds_at) > 45_000);
  const suspended = (m) => !!m && (m.locked || (m.suspended_until && new Date(m.suspended_until) > new Date()) || staleLive(m));
  const sameDay = (d, off) => { const a = new Date(d), b = new Date(); b.setDate(b.getDate() + off); return a.toDateString() === b.toDateString(); };
  const hhmm = (d) => new Date(d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const ddmm = (d) => new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  const dayLabel = (d) => (sameDay(d, 0) ? "Hoje" : sameDay(d, 1) ? "Amanhã" : ddmm(d));
  const code = () => [...slip].map(([id, s]) => (s.market === "1x2" ? id + CODE[s.pick] : `${id}~${s.market}.${s.pick}`)).join(",");
  const persist = () => sessionStorage.setItem("rs-slip", code());
  const num = (v) => Number(String(v).replace(",", ".")) || 0;
  const mobile = () => matchMedia("(max-width: 1000px)").matches;
  const KP = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"];

  function syncSlip() {
    for (const [id, s] of slip) {
      const m = matches.find((x) => x.id === id);
      const cur = oddOf(m, s.market, s.pick);
      if (!cur) { slip.delete(id); continue; }
      s.odd = cur;
    }
  }
  function paint() {
    syncSlip();
    render();
    if (document.activeElement?.id !== "stake") renderSlip();
  }
  const LIST_COLS = "id,external_id,sport,league,home,away,starts_at,odd_home,odd_draw,odd_away,status,result,score_home,score_away,score365_home,score365_away,clock_secs,clock_at,locked,suspended_until,suspend_reason,minute,period,bb_lh,bb_la,home_logo,away_logo,league_logo,odds_at,n_markets";
  async function loadMarkets(ids) {
    ids = ids.filter(Boolean);
    if (!ids.length) return;
    const { data } = await sb.from("matches").select("id,markets").in("id", ids);
    for (const r of data || []) { const m = matches.find((x) => x.id === r.id); if (m) m.markets = r.markets; }
    paint();
  }
  // ao vivo: placar e minuto do 365Scores (chegam antes da API-Football); sem eles, os da API
  function live365(r) {
    if (r.status !== "live") return r;
    if (r.score365_home != null) { r.score_home = r.score365_home; r.score_away = r.score365_away; }
    const age = (Date.now() - Date.parse(r.clock_at || "")) / 1000;
    if (age >= 0 && age < 60 && r.clock_secs != null) r.minute = Math.floor((r.clock_secs + age) / 60) + 1;
    return r;
  }
  async function load() {
    // lista sem os mercados extras (pesados): eles vêm só do jogo aberto e dos jogos no bilhete
    const { data, error } = await sb.from("matches").select(LIST_COLS).in("status", ["open", "live"]).neq("sport", "Basquete").eq("no365", false).order("starts_at");
    if (error) { list.innerHTML = `<p class="empty">Erro ao carregar jogos.</p>`; return; }
    const old = new Map(matches.map((m) => [m.id, m]));
    matches = data.map(live365).map((r) => (old.get(r.id)?.markets ? { ...r, markets: old.get(r.id).markets } : r));
    loadMarkets([...slip.keys()]);
    lastFull = Date.now();
    sb.rpc("sports_heat").then(({ data }) => { if (data) { heat = new Map(data.map((h) => [h.match_id, h.n])); paint(); } });
    paint();
    loadPools();
    await loadBoost();
  }
  // jogo com bolão aberto fica em primeiro na lista do dia dele (Próximos, Calendário, Hoje)
  async function loadPools() {
    const list = await RS.rpc("pools_list").catch(() => null);
    const ids = new Set((list || []).filter((p) => p.can_join).map((p) => p.match_id));
    if ([...ids].join() === [...poolMatches].join()) return;
    poolMatches = ids;
    paint();
  }
  async function loadBoost() {
    boost = await RS.rpc("boost_today").catch(() => null);
    paint();
  }
  const clock = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return [t / 3600, (t % 3600) / 60, t % 60].map((x) => String(Math.floor(x)).padStart(2, "0")).join(":"); };
  let boostShown = false;
  function paintBoost() {
    const el = RS.$("#boost-card"), m = boost && matches.find((x) => x.id === boost.match);
    if (!el) return;
    boostShown = boostOn(m, boost?.pick);
    const show = !!m && Date.now() < new Date(boost.ends_at) && new Date(m.starts_at) > Date.now();
    el.classList.toggle("hidden", !show);
    if (!show) { el.innerHTML = ""; return; }
    const on = boostOn(m, boost.pick), base = oddRaw(m, "1x2", boost.pick), team = boost.pick === "home" ? m.home : m.away;
    const lg = (u) => (safeUrl(u) ? `<img src="${RS.esc(u)}" alt="">` : "");
    el.innerHTML = `<div class="bst-top"><b class="bst-tag">${RS.icon("bolt")} ODD TURBINADA</b>
        <span class="bst-clock"><small>${on ? "Acaba em" : "Começa em"}</small><b id="bst-clock">${clock(new Date(on ? boost.ends_at : boost.starts_at) - Date.now())}</b></span></div>
      <div class="bst-match"><span class="bst-lg">${RS.esc(lname(m.league))} · ${dayLabel(m.starts_at)} ${hhmm(m.starts_at)}</span>
        <div class="bst-teams"><span>${lg(m.home_logo)}<b>${RS.esc(m.home)}</b></span><i>x</i><span>${lg(m.away_logo)}<b>${RS.esc(m.away)}</b></span></div></div>
      <div class="bst-pick"><div><small>Resultado Final</small><b>${RS.esc(team)} vence</b></div>
        <button class="odd bst-odd${isSel(m.id, "boost", boost.pick) ? " selected" : ""}" data-id="${m.id}" data-pick="${boost.pick}" data-mk="boost"${on && !suspended(m) ? "" : " disabled"}>
          <s>${base.toFixed(2)}</s><b>${boosted(m, boost.pick).toFixed(2)}</b></button></div>
      <p class="bst-rules"><b>Sem cash out</b> nesta odd${Number(boost.max_stake) > 0 ? ` · Aposta máxima ${RS.money(boost.max_stake)}` : ""} · Só 1 jogo por dia</p>
      <button class="bst-normal odd${isSel(m.id, "1x2", boost.pick) ? " selected" : ""}" data-id="${m.id}" data-pick="${boost.pick}"${suspended(m) ? " disabled" : ""}>
        <span>Quer cash out? Aposte na odd normal</span><b>${base.toFixed(2)}</b></button>`;
  }
  setInterval(() => {
    if (!boost) return;
    const c = RS.$("#bst-clock"), on = boostOn(matches.find((x) => x.id === boost.match), boost.pick);
    const left = new Date(on ? boost.ends_at : boost.starts_at) - Date.now();
    if (on !== boostShown || left <= 0) paint();
    else if (c) c.textContent = clock(left);
  }, 1000);
  // aplica uma linha atualizada (consulta dos jogos ao vivo) sem recarregar a lista inteira
  function applyPayload(payload) {
    const row = payload.new?.id ? payload.new : null;
    const id = row?.id || payload.old?.id;
    if (!id) return;
    const i = matches.findIndex((m) => m.id === id);
    const visible = row && (row.status === "open" || row.status === "live");
    if (!visible) { if (i >= 0) matches.splice(i, 1); return; }
    if (i >= 0) matches[i] = { ...matches[i], ...row };
    else {
      matches.push(row);
      matches.sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
    }
  }

  // ---------- jogos ----------
  function oddBtn(m, pick) {
    const odd = m["odd_" + pick];
    if (!odd) return pick === "draw" ? "" : `<button class="odd" disabled><small>${PICK[pick]}</small><b>-</b></button>`;
    if (suspended(m)) return `<button class="odd" disabled title="Mercado suspenso"><small>${PICK[pick]}</small><b>${RS.icon("lock")}</b></button>`;
    const sel = isSel(m.id, "1x2", pick);
    return `<button class="odd ${sel ? "selected" : ""}" data-id="${m.id}" data-pick="${pick}"><small>${PICK[pick]}</small><b>${Number(odd).toFixed(2)}</b></button>`;
  }
  const odds = (m) => `<div class="odds">${["home", "draw", "away"].map((p) => oddBtn(m, p)).join("")}</div>`;
  const score = (m) => (m.score_home != null ? `<b class="score">${m.score_home} - ${m.score_away}</b>` : "");

  const boostRow = (m) => (boostOn(m, boost?.pick) && !suspended(m) ? `<button class="odd boost-row${isSel(m.id, "boost", boost.pick) ? " selected" : ""}" data-id="${m.id}" data-pick="${boost.pick}" data-mk="boost">
      <small>${RS.icon("bolt")} Odd turbinada · ${RS.esc(boost.pick === "home" ? m.home : m.away)} vence · sem cash out</small><span><s>${oddRaw(m, "1x2", boost.pick).toFixed(2)}</s><b>${boosted(m, boost.pick).toFixed(2)}</b></span></button>` : "");
  const row = (m) => `<div class="row">
      <div class="row-time">${live(m) ? `<i class="live">${m.sport === "Basquete" ? RS.esc(m.period || "AO VIVO") : m.period === "HT" ? "Intervalo" : m.minute ? m.minute + "'" : "AO VIVO"}</i>${score(m)}` : `${ddmm(m.starts_at)} <br>${hhmm(m.starts_at)}`}</div>
      <div class="row-teams"><span>${crest(m, "home")}${RS.esc(m.home)}</span><span>${crest(m, "away")}${RS.esc(m.away)}</span>
        <small>${lico(m.league)} ${RS.esc(lname(m.league))}</small></div>
      <div class="row-odds">${odds(m)}</div>
      ${boostRow(m)}
      <button class="fav ${favs.has(m.id) ? "on" : ""}" data-fav="${m.id}" aria-label="Favoritar">${RS.icon("star")}</button>
      ${(m.markets ? extras(m).length : m.n_markets) ? `<button class="more-mk" data-more="${m.id}">+${m.markets ? extras(m).length : m.n_markets} mercados</button>` : ""}
    </div>`;

  // tela do jogo: mercados em blocos que abrem e fecham, separados por abas
  const MV_TABS = { all: "Todos", main: "Principais", points: "Pontos", goals: "Gols", corners: "Escanteios", cards: "Cartões", shots: "Chutes no Gol", fouls: "Faltas", throwins: "Laterais" };
  // placar exato em 3 colunas: vitória da casa, empate, vitória do visitante
  const CS_COLS = [(h, a) => h > a, (h, a) => h === a, (h, a) => h < a];
  const csRows = (m) => {
    const ks = Object.keys(m.markets?.cs || {}).sort((x, y) => (+x[1] + +x[2]) - (+y[1] + +y[2]) || Math.abs(x[1] - x[2]) - Math.abs(y[1] - y[2]) || x[1] - y[1] || x[2] - y[2]);
    const cols = CS_COLS.map((f) => ks.filter((k) => f(+k[1], +k[2])));
    return Array.from({ length: Math.max(...cols.map((c) => c.length)) }, (_, i) => cols.map((c) => c[i] ? ["cs", c[i], MK.cs[1][c[i]]] : [null]));
  };
  const MV_GROUPS = [
    { key: "r", tab: "main", name: "Resultado Final", rows: (m) => m.sport === "Basquete" ? [] : [[["1x2", "home", m.home], ["1x2", "draw", "Empate"], ["1x2", "away", m.away]]] },
    { key: "w", tab: "main", name: "Vencedor (inclui prorrogação)", rows: (m) => m.sport === "Basquete" ? [[["1x2", "home", m.home], ["1x2", "away", m.away]]] : [] },
    { key: "hc", tab: "main", name: "Handicap de Pontos", rows: (m) => hcKeys(m).map((k) => [[k, "home", `${m.home} ${hcLine(k)}`], [k, "away", `${m.away} ${hcLine(k, -1)}`]]) },
    { key: "pts", tab: "points", name: "Total de Pontos Mais/Menos", rows: (m) => ptKeys(m).map((k) => [[k, "over", mkDef(k)[1].over], [k, "under", mkDef(k)[1].under]]) },
    { key: "ht", tab: "main", name: "Resultado 1º Tempo", rows: (m) => [[["ht1x2", "home", m.home], ["ht1x2", "draw", "Empate"], ["ht1x2", "away", m.away]]] },
    { key: "ou", tab: "goals", name: "Total de Gols Mais/Menos", rows: () => ["ou05", "ou15", "ou25", "ou35", "ou45", "ou55"].map((k) => Object.entries(MK[k][1]).map(([p, l]) => [k, p, l])) },
    { key: "eg", tab: "goals", name: "Gols Exatos", rows: () => [[0, 1, 2], [3, 4, 5], [6]].map((r) => r.map((n) => ["eg", "g" + n, `${n} ${n === 1 ? "gol" : "gols"}`])) },
    { key: "cs", tab: "goals", name: "Placar Exato", rows: csRows },
    { key: "gh", tab: "goals", name: (m) => `Gols ${m.home} Mais/Menos`, rows: pxRows("gh") },
    { key: "ga", tab: "goals", name: (m) => `Gols ${m.away} Mais/Menos`, rows: pxRows("ga") },
    { key: "hto", tab: "goals", name: "Gols 1º Tempo Mais/Menos", rows: pxRows("hto") },
    { key: "btts", tab: "goals", name: "Ambas equipes Marcam", rows: () => [[["btts", "yes", "Sim"], ["btts", "no", "Não"]]] },
    { key: "btts1", tab: "goals", name: "Ambas Marcam 1º Tempo", rows: () => [[["btts1", "yes", "Sim"], ["btts1", "no", "Não"]]] },
    { key: "btts2", tab: "goals", name: "Ambas Marcam 2º Tempo", rows: () => [[["btts2", "yes", "Sim"], ["btts2", "no", "Não"]]] },
    { key: "dc", tab: "main", name: "Chance Dupla", rows: (m) => [[["dc", "1x", `${m.home} ou Empate`], ["dc", "x2", `Empate ou ${m.away}`], ["dc", "12", `${m.home} ou ${m.away}`]]] },
    { key: "dnb", tab: "main", name: "Empate Anula", rows: (m) => [[["dnb", "home", m.home], ["dnb", "away", m.away]]] },
    { key: "c1x2", tab: "corners", name: "Escanteios 1X2", rows: (m) => [[["c1x2", "home", m.home], ["c1x2", "draw", "Empate"], ["c1x2", "away", m.away]]] },
    { key: "co", tab: "corners", name: "Total de Escanteios Mais/Menos", rows: (m) => coKeys(m).map((k) => [[k, "over", mkDef(k)[1].over], [k, "under", mkDef(k)[1].under]]) },
    { key: "ch", tab: "corners", name: (m) => `Escanteios ${m.home} Mais/Menos`, rows: pxRows("ch") },
    { key: "ca", tab: "corners", name: (m) => `Escanteios ${m.away} Mais/Menos`, rows: pxRows("ca") },
    { key: "ko", tab: "cards", name: "Total de Cartões Mais/Menos", rows: (m) => kKeys(m).map((k) => [[k, "over", mkDef(k)[1].over], [k, "under", mkDef(k)[1].under]]) },
    { key: "kh", tab: "cards", name: (m) => `Cartões ${m.home} Mais/Menos`, rows: pxRows("kh") },
    { key: "ka", tab: "cards", name: (m) => `Cartões ${m.away} Mais/Menos`, rows: pxRows("ka") },
    { key: "t1x2", tab: "shots", name: "Chutes no Gol 1X2", rows: (m) => [[["t1x2", "home", m.home], ["t1x2", "draw", "Empate"], ["t1x2", "away", m.away]]] },
    { key: "fo", tab: "fouls", name: "Total de Faltas Mais/Menos", rows: pxRows("fo") },
    { key: "th", tab: "throwins", name: "Total de Laterais Mais/Menos", rows: pxRows("th") },
    { key: "to", tab: "shots", name: "Total de Chutes no Gol Mais/Menos", rows: (m) => stKeys(m, "t").map((k) => [[k, "over", mkDef(k)[1].over], [k, "under", mkDef(k)[1].under]]) },
  ];
  const mvBtn = (m, [mk, p, label]) => {
    if (!mk) return `<span></span>`;
    const odd = oddOf(m, mk, p);
    if (!odd) return "";
    if (suspended(m)) return `<button class="odd" disabled><small>${RS.esc(label)}</small><b>${RS.icon("lock")}</b></button>`;
    return `<button class="odd ${isSel(m.id, mk, p) ? "selected" : ""}" data-id="${m.id}" data-mk="${mk}" data-pick="${p}"><small>${RS.esc(label)}</small><b>${odd.toFixed(2)}</b></button>`;
  };
  function renderMv() {
    let el = RS.$("#mv");
    const m = mvId != null && matches.find((x) => x.id === mvId);
    document.body.classList.toggle("mv-open", !!m);
    if (!m) { el?.remove(); return; }
    if (!el) { el = document.createElement("section"); el.id = "mv"; el.className = "mv"; document.body.append(el); }
    const bb = bbOn.has(m.id) && bbReady(m), canBB = bbReady(m);
    const avail = MV_GROUPS.map((g) => ({ ...g, html: g.rows(m).map((r) => r.map((b) => mvBtn(m, b)).join("")).filter(Boolean) }))
      .filter((g) => g.html.length && (!bb || g.ca !== false));
    const tabs = Object.entries(MV_TABS).filter(([k]) => k === "all" || avail.some((g) => g.tab === k));
    if (!tabs.some(([k]) => k === mvTab)) mvTab = "all";
    const groups = avail.filter((g) => mvTab === "all" || g.tab === mvTab);
    const allClosed = groups.length && groups.every((g) => mvClosed.has(g.key));
    const top = live(m)
      ? `<i class="live">${m.sport === "Basquete" ? RS.esc((m.period ? m.period + " " : "") + "AO VIVO") : m.period === "HT" ? "Intervalo" : (m.minute ? m.minute + "' " : "") + "AO VIVO"}</i>`
      : new Date(m.starts_at).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }) + " " + hhmm(m.starts_at);
    const sc = m.score_home != null ? `<b class="mv-score">${m.score_home} - ${m.score_away}</b>` : `<i class="mv-vs">x</i>`;
    const keep = el.querySelector(".mv-body")?.scrollTop || 0;
    RS.morph(el, `<div class="mv-head"><button class="mv-back" data-mvclose aria-label="Voltar">←</button><small>${lico(m.league)} ${RS.esc(lname(m.league))}</small></div>
      <div class="mv-match"><div class="mv-date">${top}</div>
        <div class="mv-teams"><span>${crest(m, "home")}${RS.esc(m.home)}</span>${sc}<span>${RS.esc(m.away)}${crest(m, "away")}</span></div></div>
      <div class="mv-bar"><div class="mv-tw"><button class="mv-arr l" data-mvscroll="-1" aria-label="Mercados anteriores"></button><div class="mv-tabs">${tabs.map(([k, l]) => `<button class="${mvTab === k ? "on" : ""}" data-mvtab="${k}">${l}</button>`).join("")}</div><button class="mv-arr r" data-mvscroll="1" aria-label="Mais mercados"></button></div>
        <button class="mv-all" data-mvall title="${allClosed ? "Abrir todos" : "Fechar todos"}">${allClosed ? "⇕" : "⇳"}</button>
        ${canBB ? `<button class="bb-toggle ${bb ? "on" : ""}" data-bb="${m.id}" aria-pressed="${bb}">CRIAR<br>APOSTA</button>` : ""}</div>
      ${bb ? `<p class="mv-hint">Escolha de 2 a ${BB_MAX} mercados deste jogo para combinar numa aposta só.</p>` : ""}
      <div class="mv-body">${groups.map((g) => `<div class="mv-acc ${mvClosed.has(g.key) ? "closed" : ""}">
        <button class="mv-acc-h" data-mvacc="${g.key}"><span>${RS.esc(typeof g.name === "function" ? g.name(m) : g.name)}</span>${canBB && g.ca !== false ? `<i class="ca">CA</i>` : ""}<i class="mv-chev"></i></button>
        <div class="mv-acc-b">${g.html.map((r) => `<div class="odds">${r}</div>`).join("")}</div></div>`).join("")
        || `<p class="empty">Nenhum mercado disponível nesta aba.</p>`}</div>`);
    el.querySelector(".mv-body").scrollTop = keep;
    tabArrows(el.querySelector(".mv-tabs"));
  }

  const FEAT_IMG = { futebol: 8, basquete: 3, tenis: 2, volei: 1 };
  const hash = (t) => [...String(t)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  // foto de fundo por esporte; no futebol a foto é fixa por liga, para os jogos da mesma liga ficarem iguais
  function featImg(m, key) {
    const n = FEAT_IMG[key] ? key : "futebol";
    return `img/feat/${n}-${(hash(n === "futebol" ? m.league : m.id) % FEAT_IMG[n]) + 1}.webp`;
  }

  // foto do time que vai jogar (fanart do time ou recorte de jogador, do TheSportsDB): a função team-art busca e guarda em team_art.
  // Enquanto não chega (ou se o time não tiver foto), fica a foto genérica.
  const ART_SPORT = { futebol: 1, basquete: 1 };
  const art = {}, artWant = new Set();
  let artTimer = 0, featTop = null, heat = new Map();
  const brl = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const fav = (m) => (Number(m.odd_home) && Number(m.odd_home) <= Number(m.odd_away || 99) ? "home" : "away");
  // bilhetes prontos: 3 combos montados com os jogos de hoje/amanhã ainda não começados
  function combos() {
    const now = Date.now(), base = matches.filter((m) => m.sport === "Futebol" && !live(m) && !suspended(m) && m.odd_home && m.odd_away
      && new Date(m.starts_at) - now < 36 * 36e5 && new Date(m.starts_at) > now);
    const fo = (m) => Number(m["odd_" + fav(m)]), dog = (m) => (fav(m) === "home" ? "away" : "home"), used = new Set();
    const take = (arr, n) => { const r = []; for (const m of arr) { if (r.length >= n) break; if (!used.has(m.id)) { r.push(m); used.add(m.id); } } return r; };
    const score = (m) => (heat.get(m.id) || 0) * 2 + fame(m.home) + fame(m.away);
    const zs = take(base.filter((m) => { const o = Number(m["odd_" + dog(m)]); return o >= 2.5 && o <= 4.5 && o > fo(m); }).sort((a, b) => score(b) - score(a)), 3);
    const cs = [
      { t: "🔥 Em alta", ms: take(base.filter((m) => heat.has(m.id) && fo(m) < 2.6).sort((a, b) => score(b) - score(a)), 2) },
      { t: "👑 Favoritos", ms: take(base.filter((m) => fo(m) >= 1.2 && fo(m) <= 1.6).sort((a, b) => score(b) - score(a) || fo(a) - fo(b)), 2) },
      { t: "🚀 Turbo", ms: take(base.filter((m) => fo(m) >= 1.6 && fo(m) <= 2.3).sort((a, b) => score(b) - score(a)), 3) },
    ].filter((c) => c.ms.length >= 2);
    return cs.map((c, i) => {
      const legs = c.ms.map((m) => ({ m, pk: fav(m) })), z = zs[i];
      if (z) legs.push({ m: z, pk: dog(z), z: 1 });
      return { ...c, legs, odd: legs.reduce((a, l) => a * Number(l.m["odd_" + l.pk]), 1) };
    });
  }
  function paintCombos(home) {
    const el = RS.$("#sp-combos"), cs = home ? combos() : [];
    el.classList.toggle("hidden", !cs.length);
    const nm = (l) => (l.pk === "home" ? l.m.home : l.m.away);
    RS.$("#sp-combos-list").innerHTML = cs.map((c, i) => `<div class="cb-card cb-${i}" title="${RS.esc(c.legs.map(nm).join(" + "))}">
      <div class="cb-h"><b>${c.t}</b><em>odd ${c.odd.toFixed(2)}</em></div>
      <div class="cb-cr">${c.legs.map((l) => (l.z ? `<span class="cb-z">${crest(l.m, l.pk)}<i>🦓</i></span>` : crest(l.m, l.pk))).join("")}<small>${c.legs.some((l) => l.z) ? "c/ zebra " + RS.esc(nm(c.legs.find((l) => l.z))) : c.legs.length + " jogos"}</small></div>
      <button type="button" class="cb-go" data-combo="${c.legs.map((l) => l.m.id + ":" + l.pk).join(",")}">R$ 10 vira <b>${brl(10 * c.odd)}</b></button></div>`).join("");
  }
  async function loadSpWins() {
    const el = RS.$("#sp-wins"), { data } = await sb.rpc("sports_winners");
    if (!el || !data?.length) return;
    const r = data.map((w) => `<span class="cz-win">🏆 <b>${RS.esc(w.who)}</b> ganhou <strong>${brl(w.win)}</strong> em ${RS.esc(w.game || "")}${w.odd >= 5 ? ` <i>odd ${Number(w.odd).toFixed(2)}</i>` : ""}</span>`).join("");
    el.innerHTML = `<div class="cz-wins-t" style="animation-duration:${Math.max(25, data.length * 6)}s">${r}${r}</div>`;
    el.classList.remove("hidden");
  }
  try { localStorage.removeItem("rs-team-art:v2"); } catch {}
  function loadArt() {
    const keys = [...artWant];
    artWant.clear();
    keys.forEach((k) => (art[k] = []));
    sb.from("team_art").select("key,urls").in("key", keys).then(({ data }) => {
      if (!data?.length) return;
      for (const r of data) art[r.key] = r.urls || [];
      if (featTop) RS.morph(RS.$("#feat-cards"), featTop.map(feat).join(""));
    });
  }
  function teamArt(m, key) {
    if (!ART_SPORT[key]) return null;
    const ks = [m.home, m.away].map((n) => key + ":" + n), miss = ks.filter((k) => !(k in art));
    if (miss.length) { miss.forEach((k) => artWant.add(k)); clearTimeout(artTimer); artTimer = setTimeout(loadArt); }
    const u = ks.map((k) => art[k]).find((x) => x && x.length);
    return u ? u[hash(m.id) % u.length] : null;
  }

  function featBg(m, key) {
    const t = teamArt(m, key), base = `--feat-base:url('${featImg(m, key)}')`;
    if (!t) return `--feat-img:url('${featImg(m, key)}');${base}`;
    const player = t.startsWith("p:");
    return `--feat-img:url('${RS.esc(player ? t.slice(2) : t)}');${base}${player ? ";--feat-pos:left -8px bottom;--feat-size:auto 94%" : ""}`;
  }

  function feat(m) {
    const sp = "sp-" + m.sport.normalize("NFD").replace(/[^\w]/g, "").toLowerCase();
    const top = live(m)
      ? `<i class="live">${m.sport === "Basquete" ? RS.esc((m.period ? m.period + " " : "") + "AO VIVO") : m.period === "HT" ? "Intervalo" : m.minute ? m.minute + "' AO VIVO" : "AO VIVO"}</i>${m.score_home != null ? ` ${m.score_home} - ${m.score_away}` : ""}`
      : `${RS.icon("clock")} ${dayLabel(m.starts_at)} ${hhmm(m.starts_at)}`;
    const big = safeUrl(m.home_logo) && safeUrl(m.away_logo)
      ? `<div class="feat-crests"><img src="${RS.esc(m.home_logo)}" alt=""><img src="${RS.esc(m.away_logo)}" alt=""></div>` : "";
    const hn = heat.get(m.id), fo = Number(m["odd_" + fav(m)]);
    return `<div class="feat-card ${sp}${big ? " has-crests" : ""} has-photo" style="${featBg(m, sp.slice(3))}"><div class="feat-top">${top}</div>${hn ? `<em class="feat-hot">🔥 ${hn} apostaram</em>` : ""}${big}
      <div class="feat-teams"><b>${crest(m, "home")}${RS.esc(m.home)}</b><b>${crest(m, "away")}${RS.esc(m.away)}</b></div>${odds(m)}${fo >= 1.3 && !live(m) ? `<small class="feat-win">R$ 10 no ${RS.esc(fav(m) === "home" ? m.home : m.away)} vira <b>${brl(10 * fo)}</b></small>` : ""}</div>`;
  }

  // tela principal: só os jogos de hoje que ainda não começaram
  const mainDay = (m) => !live(m) && sameDay(m.starts_at, 0);
  function visible() {
    const q = query.toLowerCase(), now = Date.now();
    return matches.filter((m) =>
      (sport === "Popular" ? league || q || m.sport === "Futebol" : m.sport === sport) &&
      (!league || (m.league === league && (lt !== "live" || live(m)))) &&
      (!q || `${m.home} ${m.away} ${m.league} ${lname(m.league)}`.toLowerCase().includes(q)) &&
      ((view === "all" && (league || q || mainDay(m))) ||
        (view === "live" && live(m)) ||
        (view === "today" && (live(m) || sameDay(m.starts_at, 0))) ||
        (view === "week" && sameDay(m.starts_at, dayOff)) ||
        (view === "fav" && favs.has(m.id)) ||
        (view === "next" && !live(m) && new Date(m.starts_at) - now < 86400000)));
  }
  const TITLE = { all: "Junte-se à ação", live: "Ao vivo", today: "Jogos de hoje", week: "Calendário de 7 dias", fav: "Favoritos", next: "Próximos jogos" };

  function render() {
    paintBoost();
    const byLeague = {};
    matches.forEach((m) => { (byLeague[m.league] ||= { n: 0, sport: m.sport }).n++; });
    const names = new Set(Object.keys(byLeague).map(lname));
    TOP.forEach((l) => { if (!names.has(lname(l))) byLeague[l] = { n: 0, sport: "Futebol" }; });
    const keep = (n) => { let k = 0; return Object.entries(byLeague).sort(byTop).filter(([l]) => TOP.includes(l) || k++ < n); };
    RS.morph(RS.$("#comp-list"), keep(Infinity).map(([l, v]) =>
      `<button class="comp-item ${league === l ? "active" : ""}" data-league="${RS.esc(l)}"><span class="comp-ico">${lico(l)}</span>
        <span><b>${RS.esc(lname(l))}</b><small>${RS.esc(v.sport)}</small></span>${v.n ? `<em>${v.n}</em>` : ""}</button>`).join("")
      || `<p class="muted small" style="padding:0 6px">Sem competições no momento.</p>`);

    const all = {};
    matches.forEach((m) => { const c = (all[m.sport] ||= { n: 0, live: 0 }); c.n++; if (live(m)) c.live++; });
    RS.morph(RS.$("#az-sports"), Object.keys(all).sort((a, b) => a.localeCompare(b, "pt-BR")).map((s) =>
      `<button class="az-item" data-az-sport="${RS.esc(s)}"><span class="az-ico">${icon(s)}</span><b>${RS.esc(s)}</b>
        ${all[s].live ? `<i class="az-live">${all[s].live} ao vivo</i>` : ""}<em>${all[s].n}</em></button>`).join("")
      || `<p class="muted small">Sem jogos no momento.</p>`);
    RS.morph(RS.$("#az-comps"), RS.$("#comp-list").innerHTML);

    const count = {};
    matches.filter((m) => (view === "live" ? live(m) : view !== "all" || league || query || mainDay(m))).forEach((m) => (count[m.sport] = (count[m.sport] || 0) + 1));
    if (sport !== "Popular" && !count[sport]) sport = "Popular";
    const sports = ["Popular", ...Object.keys(count).sort((a, b) => (b === "Futebol") - (a === "Futebol") || count[b] - count[a])];
    RS.$("#sport-pills").innerHTML = sports.map((s) => `<button class="${s === sport ? "active" : ""}" data-sport="${RS.esc(s)}">
      ${s === "Popular" ? RS.icon("grid") : icon(s)} ${RS.esc(s)}${s !== "Popular" ? ` <em>${count[s]}</em>` : ""}</button>`).join("");

    const days = RS.$("#day-pills");
    days.classList.toggle("hidden", view !== "week");
    if (view === "week") {
      days.innerHTML = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(); d.setDate(d.getDate() + i);
        const t = i === 0 ? "Hoje" : i === 1 ? "Amanhã" : d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
        return `<button class="${i === dayOff ? "active" : ""}" data-day="${i}">${t}</button>`;
      }).join("");
    }

    const home = view === "all" && sport === "Popular" && !league && !query;
    const top = featPick(matches.filter((m) => m.sport === "Futebol" && !live(m) && !suspended(m)));
    RS.$("#feat-cards").classList.toggle("hidden", !home || !top.length);
    featTop = home ? top : null;
    RS.morph(RS.$("#feat-cards"), home ? top.map(feat).join("") : "");
    RS.$("#casino-strip").classList.toggle("hidden", !home);
    RS.$("#sp-wins").classList.toggle("sp-off", !home);
    paintCombos(home);
    document.body.classList.toggle("is-home", home);
    const pop = keep(10);
    RS.$("#league-sec").classList.toggle("hidden", !home || !pop.length);
    RS.morph(RS.$("#league-chips"), home ? pop.map(([l]) =>
      `<button class="league-chip" data-league="${RS.esc(l)}"><span class="comp-ico">${lico(l)}</span>${RS.esc(lname(l))}</button>`).join("") : "");
    const lh = RS.$("#league-head");
    lh.classList.toggle("hidden", !league);
    RS.$(".action-head").classList.toggle("hidden", !!league);
    if (league) {
      const inL = matches.filter((m) => m.league === league), nLive = inL.filter(live).length;
      RS.morph(lh, `<div class="lh-top"><span class="lh-ico">${lico(league)}</span><h1>${RS.esc(lname(league))}</h1></div>
        <div class="lh-tabs"><button class="${lt === "games" ? "active" : ""}" data-lt="games">Jogos <em>${inL.length}</em></button>
          <button class="${lt === "live" ? "active" : ""}" data-lt="live">Ao vivo <em>${nLive}</em></button>
          <button data-view="all">Todas as ligas</button></div>`);
    }
    RS.$("#list-title").textContent = query ? `Busca: "${query}"` : league ? lname(league) : view === "live" ? `Jogos ao vivo (${matches.filter(live).length})` : TITLE[view];
    const onList = !RS.$("#sports").classList.contains("hidden") && !document.body.classList.contains("az-open");
    RS.$$("[data-view]").forEach((a) => a.classList.toggle("active", a.dataset.view === view && !league && !query && (onList || !a.closest(".bottom-nav"))));

    const rows = visible();
    const reset = home ? "" : `<div class="filter-bar"><button class="btn btn-outline sm" data-view="all">Ver todos os jogos</button></div>`;
    RS.morph(list, reset + (rows.length ? (league ? rows.map(row).join("") : groups(rows))
      : `<p class="empty">${view === "fav" ? "Toque na estrela de um jogo para salvá-lo nos favoritos." : view === "all" && !league && !query ? "Nenhum jogo hoje. Veja os próximos dias no Calendário." : league ? "Sem jogos abertos nesta liga agora. A próxima rodada aparece aqui assim que as odds abrirem." : "Nenhum jogo disponível no momento."}</p>`));
    renderMv();
  }

  // rótulos das colunas de odds no cabeçalho da liga (1 X 2 ou 1 2), visíveis no tema verde
  const cols = (ms) => {
    const d = ms.map((m) => !!m.odd_draw);
    if (d.some((x) => x !== d[0])) return "";
    return `<span class="lg-cols">${(d[0] ? ["1", "X", "2"] : ["1", "2"]).map((c) => `<i>${c}</i>`).join("")}</span>`;
  };

  // lista separada por campeonato, ligas principais primeiro
  function groups(rows) {
    const by = new Map();
    rows.forEach((m) => { if (!by.has(m.league)) by.set(m.league, []); by.get(m.league).push(m); });
    const pinned = (ms) => (ms.some((m) => poolMatches.has(m.id)) ? 0 : 1);
    // ao vivo sem odds da fonte (ligas pequenas) vai para o fim: primeiro o que dá para apostar
    const noLive = (m) => live(m) && !!m.external_id && (!m.odds_at || Date.now() - new Date(m.odds_at) > 300_000);
    const dead = (ms) => (ms.every(noLive) ? 1 : 0);
    by.forEach((ms) => ms.sort((a, b) => poolMatches.has(b.id) - poolMatches.has(a.id) || noLive(a) - noLive(b)));
    return [...by].sort((a, b) => pinned(a[1]) - pinned(b[1]) || dead(a[1]) - dead(b[1]) || rank(a[0]) - rank(b[0]) || b[1].length - a[1].length)
      .map(([l, ms]) => `<section class="lg-group"><button class="lg-bar" data-league="${RS.esc(l)}"><span class="comp-ico">${lico(l)}</span>
        <b>${RS.esc(lname(l))}</b><em>${ms.length}</em>${cols(ms)}</button>${ms.map(row).join("")}</section>`).join("");
  }

  function setView(v, opts = {}) {
    view = v; league = opts.league ?? null; query = opts.query ?? ""; lt = "games";
    if (v === "week") dayOff = opts.day ?? 0;
    render();
  }

  // ---------- bilhete ----------
  function toggle(id, pick, market = "1x2") {
    const m = matches.find((x) => x.id === id);
    if (!m || suspended(m)) return;
    const cur = slip.get(id);
    if (bbOn.has(id) && bbReady(m) && bbOk(market)) {
      let legs = legsOf(cur).filter(([k]) => bbOk(k));
      if (legs.some(([k, p]) => k === market && p === pick)) legs = legs.filter(([k]) => k !== market);
      else if (legs.some(([k]) => k === market)) legs = legs.map(([k, p]) => [k, k === market ? pick : p]);
      else if (legs.length >= BB_MAX) { RS.toast(`Criar Aposta: até ${BB_MAX} mercados por jogo.`, "error"); return; }
      else legs.push([market, pick]);
      if (!legs.length) slip.delete(id);
      else {
        const [mk, pk] = legs.length > 1 ? ["bb", legs.map((l) => l.join(":")).join("|")] : legs[0];
        const odd = oddOf(m, mk, pk);
        if (!odd) { RS.toast("Essa combinação não está disponível.", "error"); return; }
        slip.set(id, { market: mk, pick: pk, odd, base: odd });
      }
    } else if (cur?.market === market && cur.pick === pick) slip.delete(id);
    else {
      const odd = oddOf(m, market, pick);
      if (!odd) return;
      slip.set(id, { market, pick, odd, base: odd });
    }
    render(); renderSlip(); persist();
  }

  function restore(str) {
    if (!str) return;
    for (const part of str.split(",")) {
      const [ids, mp] = part.split("~");
      const id = Number(mp ? ids : part.slice(0, -1));
      const [market, pick] = mp ? mp.split(".") : ["1x2", UNCODE[part.slice(-1)]];
      const m = matches.find((x) => x.id === id);
      const odd = oddOf(m, market, pick);
      if (odd && !suspended(m)) slip.set(id, { market, pick, odd, base: odd });
    }
    render(); renderSlip(); persist();
  }

  let oddMax = 0;
  const capOdd = (o) => (oddMax > 0 ? Math.min(o, oddMax) : o);
  RS.rpc("bet_limits").then((l) => { oddMax = Number(l && l.total_odd_max) || 0; if (slip.size) renderSlip(); }).catch(() => {});

  function renderSlip() {
    const items = [...slip.entries()].filter(([id]) => matches.some((m) => m.id === id));
    const n = items.length;
    const total = capOdd(items.reduce((a, [, s]) => a * s.odd, 1));
    const saved = localStorage.getItem("rs-saved-slip");
    RS.$("#slip-count").textContent = n;
    box.classList.toggle("empty", !n && !saved);
    RS.$("#slip-fab").classList.toggle("hidden", !n);
    RS.$("#fab-odd").textContent = total.toFixed(2);
    RS.$("#fab-count").textContent = n;
    RS.$("#bn-count").textContent = n;
    RS.$("#bn-count").classList.toggle("hidden", !n);
    if (!n) { document.body.classList.remove("slip-open"); mode = "multi"; } // bilhete novo começa em Múltipla (com 1 jogo já vira Simples)
    const sys = mode === "system" && n >= 3;
    const multi = !sys && mode !== "single" && n > 1;
    if (sys) { sysK = Math.min(Math.max(sysK, 2), n - 1); while (sysK > 2 && nCk(n, sysK) > MAXC) sysK--; }
    const combos = sys ? kComb(items.map(([, x]) => x.odd), sysK) : [];
    RS.$$("#slip-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.mode === (sys ? "system" : multi ? "multi" : "single")));
    if (!n) {
      slipEl.innerHTML = `<div class="slip-empty">Seu bilhete está vazio.${saved ? `<br><button class="btn btn-outline sm" id="slip-load" style="margin-top:10px">Carregar bilhete guardado</button>` : ""}</div>`;
      return;
    }
    const anySusp = items.some(([id]) => suspended(matches.find((m) => m.id === id)));
    const fb = (fbNow = !sys && (multi || n === 1) ? fbs.find((f) => f.id === fbSel) || null : null);
    const fbRow = !sys && (multi || n === 1) && fbs.length ? `<div class="fb-row"><span>${RS.icon("gift")} Aposta grátis</span><div>${fbs.map((f) =>
      `<button type="button" class="fb-chip${f.id === fbSel ? " on" : ""}" data-fb="${f.id}">${RS.money(f.amount)}</button>`).join("")}</div>
      ${fb ? `<small>Odd mínima ${Number(fb.min_odd).toFixed(2)}${total < fb.min_odd ? ` · <b class="fb-warn">bilhete com ${total.toFixed(2)}</b>` : ""} · se ganhar, recebe só o lucro, sem rollover</small>` : ""}</div>` : "";
    slipEl.innerHTML = items.map(([id, s]) => {
      const m = matches.find((x) => x.id === id);
      const name = (mk, p) => (mk === "1x2" || mk === "boost" || mk === "dnb" || /^([cst]|ht)1x2$/.test(mk) ? (p === "home" ? m.home : p === "away" ? m.away : "Empate")
        : /^hc[mp]\d+$/.test(mk) ? `${p === "home" ? m.home : m.away} ${hcLine(mk, p === "home" ? 1 : -1)}` : mkDef(mk)[1][p]);
      const mkName = (mk) => (mk === "boost" ? "Resultado Final · Odd turbinada" : mk === "1x2" ? (m.sport === "Basquete" ? "Vencedor" : "Resultado Final") : /^hc[mp]\d+$/.test(mk) ? "Handicap de Pontos" : mkDef(mk, m)[0]);
      const up = s.odd > s.base;
      return `<div class="slip-item">
        <div class="si-main">${s.market === "bb"
          ? `<b class="si-bb">${RS.icon("ball")} Criar Aposta</b><small>${crest(m, "home")} ${RS.esc(m.home)} - ${RS.esc(m.away)} ${crest(m, "away")}</small>
            <ul class="si-legs">${legsOf(s).map(([k, p]) => `<li><b>${RS.esc(name(k, p))}</b><small>${RS.esc(mkName(k))}</small></li>`).join("")}</ul>`
          : `<b>${icon(m.sport)} ${RS.esc(name(s.market, s.pick))}</b><small class="si-mkt">${RS.esc(mkName(s.market))}</small>
          <small class="si-teams">${crest(m, "home")}${RS.esc(m.home)}<br>${crest(m, "away")}${RS.esc(m.away)}</small>`}
          ${s.market === "boost" ? `<small class="si-boost">${RS.icon("bolt")} Odd turbinada · <b>Sem cash out</b>${Number(boost.max_stake) > 0 ? ` · máx. ${RS.money(boost.max_stake)}` : ""}</small>` : ""}
          ${suspended(m) ? `<small class="si-lock">${RS.icon("lock")} Mercado suspenso</small>` : ""}</div>
        <div class="si-odd">${s.odd !== s.base
          ? `<s>${s.base.toFixed(2)}</s><span class="${up ? "up" : "down"}">${up ? "▲" : "▼"} ${s.odd.toFixed(2)}</span>`
          : `<span>${s.odd.toFixed(2)}</span>`}</div>
        <button class="slip-x" data-rm="${id}" aria-label="Remover">${RS.icon("trash")}</button></div>`;
    }).join("") + `
      ${mode === "system" && n < 3 ? `<p class="muted small sys-hint">Sistema precisa de pelo menos 3 seleções.</p>` : ""}
      ${sys ? `<div class="sys-row"><span>Combinações</span><select class="input" id="sys-k">${Array.from({ length: n - 2 }, (_, i) => i + 2).filter((k) => nCk(n, k) <= MAXC)
        .map((k) => `<option value="${k}" ${k === sysK ? "selected" : ""}>${KNAME[k] || k + " seleções"} ${k}/${n} · ${nCk(n, k)} apostas</option>`).join("")}</select></div>` : ""}
      ${fbRow}<div class="stake-row"><span>${sys ? `Sistema ${sysK}/${n} · valor por aposta` : multi ? `Múltipla ${n} seleções` : n > 1 ? `Simples · ${n} apostas` : "Simples"}</span>${multi ? `<b>${total.toFixed(2)}</b>` : ""}
        <label class="stake"><i>R$</i><input id="stake" type="text" inputmode="${mobile() ? "none" : "decimal"}" autocomplete="off" placeholder="0,00" value="${fb ? fb.amount : stakeVal}"${fb ? " readonly" : ""}></label></div>
      ${fb ? "" : `<div class="quick"><button data-stake="10">+10</button><button data-stake="50">+50</button><button data-stake="200">+200</button><button data-stake="max">MÁX</button></div>
      <div class="keypad">${KP.map((k) => `<button data-kp="${k}">${k === "del" ? "⌫" : k}</button>`).join("")}</div>`}
      ${sys || (!multi && n > 1) ? `<div class="slip-total"><span>Total apostado</span><b id="slip-total"></b></div>` : ""}
      <button class="btn btn-green w-full" id="place" ${anySusp || placing ? "disabled" : ""}>
        <b>${placing || (anySusp ? "Seleção suspensa" : fb ? `Apostar grátis <span id="pl-stake"></span>` : `Apostar agora <span id="pl-stake"></span>`)}</b>
        <small>Ganhos potenciais <span id="slip-return"></span></small></button>`;

    const stake = RS.$("#stake");
    const upd = () => {
      if (!fb) stakeVal = stake.value;
      const v = num(stake.value);
      RS.$("#slip-return").textContent = RS.money(fb ? v * Number(total.toFixed(2)) - v : sys ? combos.reduce((a, c) => a + v * Number(capOdd(c.reduce((x, o) => x * o, 1)).toFixed(2)), 0)
        : multi ? v * Number(total.toFixed(2)) : items.reduce((a, [, s]) => a + v * s.odd, 0));
      const bets = sys ? combos.length : multi ? 1 : n;
      const ps = RS.$("#pl-stake");
      if (ps) ps.textContent = RS.money(v * bets);
      const t = RS.$("#slip-total");
      if (t) t.textContent = RS.money(v * bets);
    };
    stake.oninput = upd;
    upd();
    RS.$$("[data-stake]", slipEl).forEach((c) => (c.onclick = async () => {
      if (c.dataset.stake === "max") {
        const p = await RS.profile();
        if (!p) { location.href = "login.html"; return; }
        stake.value = Math.floor((Number(p.balance) / (sys ? combos.length : multi ? 1 : n)) * 100) / 100;
      } else stake.value = Math.round((num(stake.value) + Number(c.dataset.stake)) * 100) / 100;
      upd();
    }));
    RS.$$("[data-kp]", slipEl).forEach((c) => (c.onclick = () => {
      const k = c.dataset.kp, v = String(stake.value).replace(",", ".");
      stake.value = k === "del" ? v.slice(0, -1) : k === "." ? (v.includes(".") ? v : (v || "0") + ".") : /\.\d{2}$/.test(v) || v.length >= 9 ? v : v === "0" ? k : v + k;
      upd();
    }));
    RS.$$("[data-fb]", slipEl).forEach((c) => (c.onclick = () => { fbSel = fbSel === +c.dataset.fb ? null : +c.dataset.fb; renderSlip(); }));
    RS.$$("[data-rm]", slipEl).forEach((c) => (c.onclick = () => { slip.delete(Number(c.dataset.rm)); render(); renderSlip(); persist(); }));
    const sk = RS.$("#sys-k");
    if (sk) sk.onchange = () => { sysK = Number(sk.value); renderSlip(); };
    RS.$("#place").onclick = () => place(multi, sys ? sysK : 0);
  }

  const btnTxt = (t) => { placing = t; const b = RS.$("#place"); if (b) { b.disabled = true; b.innerHTML = `<b>${t}</b>`; } };

  const betTeams = (sel) => sel.flatMap((x) => { const m = matches.find((y) => y.id === x.match_id); return m ? [m.home, m.away] : []; });

  async function place(multi, k = 0) {
    if (placing) return;
    if (!(await RS.user())) { location.href = "login.html"; return; }
    if (fbNow) return placeFree(fbNow);
    const stake = num(RS.$("#stake").value);
    if (!(stake > 0)) { RS.toast("Digite o valor da aposta.", "error"); return; }
    btnTxt("Enviando aposta…");
    const sel = [...slip.entries()].map(([match_id, s]) => ({ match_id, market: s.market, pick: s.pick }));
    const groups = k ? kComb(sel, k) : multi ? [sel] : sel.map((s) => [s]);
    const teams = betTeams(sel);
    const ok = [];
    try {
      for (const g of groups) {
        // ao vivo: o servidor espera alguns segundos e confere o jogo de novo antes de aceitar
        const r = await RS.rpc("place_bet_request", { p_selections: g, p_stake: stake });
        let id = r.bet;
        if (id == null) {
          for (let s = r.wait; s > 0; s--) { btnTxt(`Confirmando aposta… ${s}s`); await new Promise((res) => setTimeout(res, 1000)); }
          btnTxt("Conferindo o jogo…");
          id = await RS.rpc("place_bet_confirm", { p_request: r.request });
          if (id == null) throw new Error((await RS.rpc("place_bet_reason", { p_request: r.request })) || "Aposta recusada");
        }
        ok.push(id);
        if (!k) g.forEach((s) => slip.delete(s.match_id));
      }
      if (k) slip.clear();
      RS.toast(ok.length > 1 ? `${ok.length} apostas feitas! Boa sorte.` : `Aposta #${ok[0]} feita! Boa sorte.`, "ok");
      document.body.classList.remove("slip-open");
      setTimeout(() => RS.poolNudge?.(teams), 1500);
    } catch (e) {
      RS.toast((ok.length ? `${ok.length} aposta(s) feita(s). ` : "") + e.message, "error");
    }
    placing = "";
    RS.refreshBalance();
    render(); renderSlip(); persist();
  }

  async function placeFree(fb) {
    btnTxt("Enviando aposta grátis…");
    const sel = [...slip.entries()].map(([match_id, s]) => ({ match_id, market: s.market, pick: s.pick }));
    try {
      const id = await RS.rpc("place_freebet", { p_selections: sel, p_reward: fb.id });
      slip.clear(); fbSel = null;
      RS.toast(`Aposta grátis #${id} feita! Boa sorte.`, "ok");
      const teams = betTeams(sel);
      setTimeout(() => RS.poolNudge?.(teams), 1500);
      document.body.classList.remove("slip-open");
    } catch (e) { RS.toast(e.message, "error"); }
    placing = "";
    await loadFb();
    RS.refreshBalance();
    render(); renderSlip(); persist();
  }

  // ---------- eventos ----------
  loadSpWins();
  document.addEventListener("click", (e) => {
    const t = e.target;
    const cb = t.closest("[data-combo]");
    if (cb) {
      cb.dataset.combo.split(",").map((x) => x.split(":")).forEach(([id, pk]) => { const c = slip.get(+id); if (!(c?.market === "1x2" && c.pick === pk)) toggle(+id, pk); });
      document.body.classList.add("slip-open");
      return;
    }
    const lb = t.closest("[data-lt]");
    if (lb) { lt = lb.dataset.lt; render(); return; }
    const v = t.closest("[data-view]");
    if (v) { setView(v.dataset.view); if (!v.matches("a")) scrollTo({ top: 0, behavior: "smooth" }); return; }
    const az = t.closest("[data-az-sport]");
    if (az) {
      document.querySelector('[data-tabs] [data-tab="sports"]').click();
      document.body.classList.remove("az-open");
      RS.$$(".bottom-nav a").forEach((x) => x.classList.toggle("active", x.dataset.view === "all"));
      setView("all"); sport = az.dataset.azSport; render();
      scrollTo({ top: RS.$("#list-title").getBoundingClientRect().top + scrollY - 70 });
      return;
    }
    const s = t.closest("[data-sport]");
    if (s) { sport = s.dataset.sport; render(); return; }
    const l = t.closest("[data-league]");
    if (l) {
      document.querySelector('[data-tabs] [data-tab="sports"]').click();
      document.body.classList.remove("menu-open", "az-open");
      setView("all", { league: l.dataset.league });
      scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const d = t.closest("[data-day]");
    if (d) { dayOff = Number(d.dataset.day); render(); return; }
    const f = t.closest("[data-fav]");
    if (f) {
      const id = Number(f.dataset.fav);
      if (favs.has(id)) favs.delete(id); else favs.add(id);
      localStorage.setItem("rs-favs", JSON.stringify([...favs]));
      render(); return;
    }
    const bt = t.closest("[data-bb]");
    if (bt) { const id = Number(bt.dataset.bb); if (bbOn.has(id)) bbOn.delete(id); else bbOn.add(id); render(); return; }
    const mo = t.closest("[data-more]");
    if (mo) { mvId = Number(mo.dataset.more); mvTab = "all"; render(); loadMarkets([mvId]); return; }
    if (t.closest("[data-mvclose]")) { mvId = null; render(); return; }
    const ms = t.closest("[data-mvscroll]");
    if (ms) { const tb = ms.parentElement.querySelector(".mv-tabs"); tb.scrollBy({ left: Number(ms.dataset.mvscroll) * tb.clientWidth * 0.7, behavior: "smooth" }); return; }
    const mt = t.closest("[data-mvtab]");
    if (mt) { mvTab = mt.dataset.mvtab; render(); document.querySelector(`.mv-tabs [data-mvtab="${mvTab}"]`)?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }); return; }
    const ma = t.closest("[data-mvacc]");
    if (ma) { const k = ma.dataset.mvacc; if (mvClosed.has(k)) mvClosed.delete(k); else mvClosed.add(k); render(); return; }
    if (t.closest("[data-mvall]")) {
      const keys = MV_GROUPS.map((g) => g.key), shut = keys.every((k) => mvClosed.has(k));
      keys.forEach((k) => (shut ? mvClosed.delete(k) : mvClosed.add(k))); render(); return;
    }
    const b = t.closest(".odd[data-id]");
    if (b) toggle(Number(b.dataset.id), b.dataset.pick, b.dataset.mk || "1x2");
  });
  RS.$("#slip-tabs").onclick = (e) => { const b = e.target.closest("[data-mode]"); if (b) { mode = b.dataset.mode; renderSlip(); } };
  RS.$("#slip-clear").onclick = () => { slip.clear(); render(); renderSlip(); persist(); };
  RS.$("#slip-save").onclick = () => {
    if (!slip.size) { RS.toast("Adicione seleções antes de guardar.", "error"); return; }
    localStorage.setItem("rs-saved-slip", code());
    RS.toast("Bilhete guardado neste aparelho.", "ok");
  };
  let myRef = "";
  RS.user().then((u) => { if (u) myRef = u.id.slice(0, 8); }, () => {});
  RS.$("#slip-share").onclick = async () => {
    if (!slip.size) { RS.toast("Adicione seleções para compartilhar.", "error"); return; }
    const url = `${location.origin}${location.pathname}?${myRef ? `ref=${myRef}&` : ""}b=${code()}#sports`;
    try {
      if (navigator.share) await navigator.share({ title: "Meu bilhete Real Sports", url });
      else { await navigator.clipboard.writeText(url); RS.toast("Link do bilhete copiado!", "ok"); }
    } catch { /* cancelado */ }
  };
  slipEl.addEventListener("click", (e) => { if (e.target.id === "slip-load") restore(localStorage.getItem("rs-saved-slip")); });
  RS.$("#slip-fab").onclick = () => document.body.classList.add("slip-open");

  window.RSsports = {
    get matches() { return matches; },
    useFreebet(id) { fbSel = id; loadFb(); document.body.classList.toggle("slip-open", slip.size > 0); },
    suspended, setView,
    search(q) { document.querySelector('[data-tabs] [data-tab="sports"]').click(); setView("all", { query: q.trim() }); scrollTo({ top: 0 }); },
    add(sels, stake) {
      const next = new Map();
      sels.forEach(({ id, pick, market = "1x2" }) => {
        const m = matches.find((x) => x.id === id), odd = oddOf(m, market, pick);
        if (odd && !suspended(m)) next.set(id, { market, pick, odd, base: odd });
      });
      if (!next.size) return 0;
      slip.clear();
      next.forEach((v, k) => slip.set(k, v));
      mode = "multi";
      if (stake) stakeVal = String(stake);
      render(); renderSlip(); persist();
      document.body.classList.add("slip-open");
      return slip.size;
    },
  };

  loadFb();
  document.addEventListener("rs:balance", loadFb);

  // odds e placar ao vivo por consulta curta só dos jogos ao vivo; sem tempo real na tabela matches
  // (cada linha alterada virava 1 mensagem do Realtime por jogador conectado e estourava a cota)
  const LIVE_MS = 8000, FULL_MS = 180000;
  let lastFull = 0;
  const sportsOpen = () => !document.getElementById("sports")?.classList.contains("hidden");
  const needFeed = () => sportsOpen() || slip.size > 0;
  async function pollLive() {
    const { data, error } = await sb.from("matches").select(LIST_COLS).eq("status", "live").neq("sport", "Basquete").eq("no365", false);
    if (error || !data) return;
    const ids = new Set(data.map((r) => r.id)), hits = [];
    for (const row of data.map(live365)) {
      const prev = matches.find((m) => m.id === row.id);
      const goal = !!prev && (Number(prev.score_home) !== Number(row.score_home) || Number(prev.score_away) !== Number(row.score_away));
      if (goal || row.locked || (row.suspended_until && new Date(row.suspended_until) > new Date())) hits.push({ id: row.id, goal });
      applyPayload({ new: row });
    }
    for (let i = matches.length - 1; i >= 0; i--) if (live(matches[i]) && !ids.has(matches[i].id)) matches.splice(i, 1);
    if (hits.length) document.dispatchEvent(new CustomEvent("rs:match-lock", { detail: hits }));
    const mk = [...new Set([...slip.keys(), mvId])].filter((id) => ids.has(id));
    if (mk.length) await loadMarkets(mk); else paint();
  }
  const refresh = () => (Date.now() - lastFull > FULL_MS ? load() : pollLive());
  setInterval(() => {
    if (document.hidden || !needFeed()) return;
    if (Date.now() - lastFull > FULL_MS) load();
    else if (matches.some((m) => live(m) || new Date(m.starts_at) <= Date.now())) pollLive();
  }, LIVE_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && needFeed()) refresh(); });
  document.addEventListener("rs:tab", (e) => {
    if (e.detail !== "sports") return;
    paint();
    refresh();
  });

  (async () => {
    await load();
    const shared = new URLSearchParams(location.search).get("b");
    const saved = sessionStorage.getItem("rs-slip");
    // seleções de outros mercados (id~mercado.palpite) precisam das odds de matches.markets
    const mkIds = [saved, shared].join(",").split(",").filter((p) => p.includes("~")).map((p) => Number(p.split("~")[0]));
    if (mkIds.length) await loadMarkets([...new Set(mkIds)]);
    restore(saved);
    if (shared) restore(shared);
    if (shared) { history.replaceState(null, "", location.pathname + location.hash); document.body.classList.add("slip-open"); }
    const jogo = Number(new URLSearchParams(location.search).get("jogo"));
    if (jogo && matches.some((m) => m.id === jogo)) {
      history.replaceState(null, "", location.pathname + location.hash);
      mvId = jogo; mvTab = "all"; render(); loadMarkets([mvId]);
    }
  })();
})();
