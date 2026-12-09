// casa nomes de times entre fontes diferentes (API-Football, 365Scores, ESPN...): palavras com 3+ letras, sem acento e sem termos genéricos
const STOP = new Set(["fc", "cf", "sc", "ac", "cd", "ad", "sk", "fk", "if", "bk", "afc", "ud", "rc", "club", "clube", "de", "the",
  "city", "united", "town", "real", "sporting", "athletic", "atletico", "esporte", "futebol", "calcio", "sport"]);
// também a sigla do nome com 3+ palavras ("Paris Saint Germain" => "psg"), para casar com fontes que usam a sigla (PSG)
export const tokens = (s: string) => {
  const w = s.replace(/ø/g, "o").replace(/ı/g, "i").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const t = new Set(w.filter((x) => x.length >= 3 && !STOP.has(x)));
  const core = w.filter((x) => !STOP.has(x) && !/^\d+$/.test(x));
  if (core.length >= 3) t.add(core.map((x) => x[0]).join(""));
  return t;
};
export const hits = (a: Set<string>, b: Set<string>) => [...a].filter((t) => b.has(t)).length;
