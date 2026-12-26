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
// grafias diferentes da mesma palavra entre fontes ("kahraba"/"kahrbaa", "larisa"/"larissa", "baladiyyat"/"baladiyet"):
// palavras de 5+ letras com a mesma inicial e até 1 diferença (2 com 8+ letras; troca de 2 letras vizinhas conta 1)
function close(a: string, b: string): boolean {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n < 5 || a[0] !== b[0]) return false;
  const max = n >= 8 ? 2 : 1;
  if (Math.abs(a.length - b.length) > max) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length] <= max;
}
// como hits, mas aceita grafia parecida: usar só onde os DOIS times precisam bater
export const near = (a: Set<string>, b: Set<string>) => [...a].filter((t) => [...b].some((u) => close(t, u))).length;
