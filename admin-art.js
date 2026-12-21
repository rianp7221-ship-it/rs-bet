// =====================================================
//  admin-art.js — Admin → Gerar arte: imagem de divulgação de um jogo ou de um bilhete ganho
//  Cores tiradas dos escudos; modelo e detalhes variam por jogo e a cada "Outra variação".
// =====================================================
(() => {
  const esc = RS.esc, TZ = "America/Sao_Paulo", BRAND = "#ff4d00", SITE = "realsports.online";
  const main = () => RS.$("#adm-main");
  const SIZES = { feed: [1080, 1350], story: [1080, 1920], quad: [1080, 1080] };
  // posições (px na largura 1080) por formato
  const LAYOUT = {
    feed: { brand: 60, league: 180, cy: 470, cs: 300, gap: 55, name: 54, ty: 800, bh: 140, oy: 900, oh: 110, fy: 1072, ch: 96, link: 58 },
    story: { brand: 170, league: 300, cy: 680, cs: 360, gap: 70, name: 58, ty: 1080, bh: 160, oy: 1210, oh: 124, fy: 1450, ch: 104, link: 66 },
    quad: { brand: 36, league: 140, cy: 370, cs: 220, gap: 46, name: 46, ty: 625, bh: 118, oy: 712, oh: 96, fy: 860, ch: 84, link: 52 },
  };
  const MODELS = [["auto", "Automático"], ["split", "Confronto diagonal"], ["neon", "Neon"], ["pitch", "Estádio"], ["waves", "Ondas"], ["brand", "Laranja Real Sports"]];

  // ligas principais (mesma ordem da lista de jogos do site)
  const TOP = ["Brazil Série A", "Brazil Série B", "Copa do Brasil", "CONMEBOL Libertadores", "CONMEBOL Sudamericana",
    "UEFA Champions League", "Premier League", "La Liga", "Serie A - Italy", "Bundesliga", "Ligue 1", "UEFA Europa League"];

  // .zip sem compressão (PNG já é comprimido)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const parts = [], central = [];
    let off = 0;
    for (const f of files) {
      const name = new TextEncoder().encode(f.name), crc = crc32(f.data), n = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, name.length, true);
      parts.push(h, name, f.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(c, name);
      off += 30 + name.length + n;
    }
    const size = central.reduce((t, x) => t + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, e], { type: "application/zip" });
  }

  const imgCache = new Map();
  const loadImg = (u) => {
    if (!u) return Promise.resolve(null);
    if (!imgCache.has(u)) imgCache.set(u, new Promise((ok) => {
      const i = new Image(); i.crossOrigin = "anonymous";
      i.onload = () => ok(i); i.onerror = () => ok(null); i.src = u;
    }));
    return imgCache.get(u);
  };
  const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const C = ([h, s, l], dl = 0, a = 1) => `hsla(${h},${Math.round(s * 100)}%,${Math.round(Math.max(0, Math.min(1, l + dl)) * 100)}%,${a})`;

  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, s, l];
  }
  // cor predominante (saturada) do escudo; escudo preto/branco vira grafite
  function teamTone(img, name) {
    if (img) try {
      const c = document.createElement("canvas"); c.width = c.height = 40;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0, 40, 40);
      const d = x.getImageData(0, 0, 40, 40).data, bins = {};
      let opaque = 0;
      for (let k = 0; k < d.length; k += 4) {
        if (d[k + 3] < 200) continue;
        opaque++;
        const [h, s, l] = rgb2hsl(d[k], d[k + 1], d[k + 2]);
        if (s < 0.3 || l < 0.15 || l > 0.85) continue;
        const b = (bins[Math.round(h / 24) % 15] ||= { n: 0, h: 0, s: 0, l: 0 });
        b.n++; b.h += h; b.s += s; b.l += l;
      }
      const top = Object.values(bins).sort((a, b) => b.n - a.n)[0];
      if (top && top.n > opaque * 0.06) return [Math.round(top.h / top.n), Math.min(0.85, top.s / top.n), Math.min(0.48, Math.max(0.34, top.l / top.n))];
      if (opaque) return [220, 0.12, 0.2];
    } catch { /* imagem sem CORS */ }
    return [hash(name) % 360, 0.65, 0.42];
  }

  const when = (iso) => {
    const d = new Date(iso), f = (o) => new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, ...o }).format(d);
    const key = (x) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(x);
    const today = key(new Date()), tomorrow = key(new Date(Date.now() + 864e5));
    // jogo de amanhã também sai "HOJE": a arte é salva hoje para postar no dia do jogo
    const day = key(d) === today || key(d) === tomorrow ? "HOJE" : f({ weekday: "long" }).replace("-feira", "").toUpperCase();
    return { day, isToday: key(d) === today, date: f({ day: "2-digit", month: "2-digit" }), time: f({ hour: "2-digit", minute: "2-digit" }), dayKey: key(d) };
  };
  const odd = (v) => (Number(v) > 1 ? Number(v).toFixed(2) : null);

  // ---------- desenho ----------
  function rr(x, X, Y, w, h, r) { x.beginPath(); x.roundRect(X, Y, w, h, r); }
  function fit(x, text, maxW, size, weight = 900) {
    do { x.font = `${weight} ${size}px Roboto, Arial, sans-serif`; size -= 2; } while (x.measureText(text).width > maxW && size > 14);
  }
  function crest(x, img, cx, cy, size, tone, name, glow) {
    x.save();
    if (glow) { x.shadowColor = glow; x.shadowBlur = size * 0.35; }
    if (img) {
      const k = size / Math.max(img.width, img.height);
      x.drawImage(img, cx - (img.width * k) / 2, cy - (img.height * k) / 2, img.width * k, img.height * k);
    } else {
      x.fillStyle = C(tone); x.beginPath(); x.arc(cx, cy, size / 2, 0, 7); x.fill();
      x.shadowBlur = 0; x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle";
      x.font = `900 ${size * 0.34}px Roboto, Arial`;
      x.fillText(name.split(/\s+/).filter((w) => w.length > 2).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || name.slice(0, 2).toUpperCase(), cx, cy);
    }
    x.restore();
  }
  function watermark(x, img, cx, cy, size, rot, alpha) {
    if (!img) return;
    x.save(); x.globalAlpha = alpha; x.translate(cx, cy); x.rotate(rot);
    const k = size / Math.max(img.width, img.height);
    x.drawImage(img, (-img.width * k) / 2, (-img.height * k) / 2, img.width * k, img.height * k);
    x.restore();
  }

  const BG = {
    split(x, W, H, A, B, r, L) {
      const t = 0.35 + r() * 0.3, s = (r() - 0.5) * 0.5;
      x.fillStyle = C(A, -0.08); x.fillRect(0, 0, W, H);
      x.fillStyle = C(B, -0.08);
      x.beginPath(); x.moveTo(W * (t + s), 0); x.lineTo(W, 0); x.lineTo(W, H); x.lineTo(W * (t - s), H); x.closePath(); x.fill();
      x.strokeStyle = "rgba(255,255,255,.9)"; x.lineWidth = 14;
      x.beginPath(); x.moveTo(W * (t + s), 0); x.lineTo(W * (t - s), H); x.stroke();
      x.strokeStyle = BRAND; x.lineWidth = 6;
      x.beginPath(); x.moveTo(W * (t + s) + 22, 0); x.lineTo(W * (t - s) + 22, H); x.stroke();
      watermark(x, L.h, W * 0.12, H * 0.55, W * 0.75, -0.25, 0.1);
      watermark(x, L.a, W * 0.9, H * 0.45, W * 0.75, 0.25, 0.1);
    },
    neon(x, W, H, A, B, r, L) {
      x.fillStyle = "#07090f"; x.fillRect(0, 0, W, H);
      for (const [t, cx] of [[A, 0.22], [B, 0.78]]) {
        const g = x.createRadialGradient(W * cx, H * 0.45, 10, W * cx, H * 0.45, W * 0.7);
        g.addColorStop(0, C(t, 0.1, 0.75)); g.addColorStop(1, C(t, 0, 0)); x.fillStyle = g; x.fillRect(0, 0, W, H);
      }
      x.lineWidth = 3;
      for (let i = 0; i < 26; i++) {
        const y = r() * H, len = 120 + r() * 380, left = r() < 0.5;
        x.strokeStyle = C(left ? A : B, 0.25, 0.25 + r() * 0.35);
        const x0 = left ? r() * W * 0.4 : W * 0.6 + r() * W * 0.4;
        x.beginPath(); x.moveTo(x0, y); x.lineTo(x0 + (left ? len : -len), y - len * 0.25); x.stroke();
      }
      x.strokeStyle = "rgba(255,255,255,.05)"; x.lineWidth = 2;
      for (let gx = 0; gx < W; gx += 60) { x.beginPath(); x.moveTo(gx, 0); x.lineTo(gx, H); x.stroke(); }
      for (let gy = 0; gy < H; gy += 60) { x.beginPath(); x.moveTo(0, gy); x.lineTo(W, gy); x.stroke(); }
    },
    pitch(x, W, H, A, B, r, L) {
      const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#0a3d22"); g.addColorStop(1, "#05170e");
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      const n = 8 + Math.floor(r() * 5);
      for (let i = 0; i < n; i += 2) { x.fillStyle = "rgba(255,255,255,.035)"; x.fillRect(0, (H / n) * i, W, H / n); }
      x.strokeStyle = "rgba(255,255,255,.18)"; x.lineWidth = 5;
      x.beginPath(); x.moveTo(0, H * 0.5); x.lineTo(W, H * 0.5); x.stroke();
      x.beginPath(); x.arc(W / 2, H * 0.5, W * 0.2, 0, 7); x.stroke();
      x.strokeRect(W * 0.22, -5, W * 0.56, H * 0.12); x.strokeRect(W * 0.22, H * 0.88, W * 0.56, H * 0.13);
      for (const [t, side] of [[A, 0], [B, 1]]) {
        const b = x.createLinearGradient(side ? W : 0, 0, side ? W * 0.55 : W * 0.45, 0);
        b.addColorStop(0, C(t, 0, 0.85)); b.addColorStop(1, C(t, 0, 0)); x.fillStyle = b; x.fillRect(0, 0, W, H);
      }
      x.save(); x.globalCompositeOperation = "lighter";
      for (let i = 0; i < 4; i++) {
        const sx = W * (0.1 + r() * 0.8), l = x.createLinearGradient(sx, 0, W / 2, H * 0.7);
        l.addColorStop(0, "rgba(255,255,255,.22)"); l.addColorStop(1, "rgba(255,255,255,0)");
        x.fillStyle = l; x.beginPath(); x.moveTo(sx - 30, 0); x.lineTo(sx + 30, 0); x.lineTo(W / 2 + 260, H * 0.75); x.lineTo(W / 2 - 260, H * 0.75); x.fill();
      }
      x.restore();
    },
    waves(x, W, H, A, B, r, L) {
      const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, C(A, -0.05)); g.addColorStop(1, C(B, -0.05));
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 6; i++) {
        const y0 = H * (0.15 + r() * 0.75), amp = 40 + r() * 110, fr = 1 + r() * 2.5, ph = r() * 6;
        x.fillStyle = i % 2 ? `rgba(255,255,255,${0.05 + r() * 0.07})` : `rgba(0,0,0,${0.08 + r() * 0.1})`;
        x.beginPath(); x.moveTo(0, H);
        for (let px = 0; px <= W; px += 20) x.lineTo(px, y0 + Math.sin((px / W) * fr * 6.28 + ph) * amp);
        x.lineTo(W, H); x.fill();
      }
      for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(255,255,255,${r() * 0.35})`; x.beginPath(); x.arc(r() * W, r() * H, 2 + r() * 5, 0, 7); x.fill(); }
    },
    brand(x, W, H, A, B, r, L) {
      const g = x.createLinearGradient(0, 0, W * (r() < 0.5 ? 1 : 0.3), H); g.addColorStop(0, "#ff6a1f"); g.addColorStop(1, "#b52e00");
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      watermark(x, L.h, W * (0.05 + r() * 0.2), H * (0.2 + r() * 0.2), W * 0.8, -0.3 + r() * 0.2, 0.13);
      watermark(x, L.a, W * (0.8 + r() * 0.15), H * (0.6 + r() * 0.2), W * 0.8, 0.1 + r() * 0.2, 0.13);
      x.strokeStyle = "rgba(255,255,255,.12)"; x.lineWidth = 40;
      for (let i = 0; i < 3; i++) { const o = r() * W; x.beginPath(); x.moveTo(o - 400, H); x.lineTo(o + 400, 0); x.stroke(); }
      x.fillStyle = C(A, 0, 0.9); x.fillRect(0, 0, 22, H); x.fillStyle = C(B, 0, 0.9); x.fillRect(W - 22, 0, 22, H);
    },
  };

  function brandMark(x, cx, y, s) {
    x.font = `900 ${s * 0.62}px Roboto, Arial`;
    const word = "REAL SPORTS", tw = x.measureText(word).width, total = s + s * 0.3 + tw, x0 = cx - total / 2;
    x.fillStyle = BRAND; rr(x, x0, y, s, s, s * 0.22); x.fill();
    x.strokeStyle = "rgba(255,255,255,.9)"; x.lineWidth = s * 0.05; x.stroke();
    x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle";
    x.font = `900 ${s * 0.5}px Roboto, Arial`; x.fillText("RS", x0 + s / 2, y + s * 0.53);
    x.textAlign = "left"; x.font = `900 ${s * 0.62}px Roboto, Arial`; x.fillText(word, x0 + s * 1.3, y + s * 0.54);
  }

  async function draw(cv, m, fmt, model, variant) {
    const [W, H] = SIZES[fmt];
    cv.width = W; cv.height = H;
    const x = cv.getContext("2d");
    await document.fonts.load("900 40px Roboto").catch(() => {});
    const [ih, ia, il] = await Promise.all([loadImg(m.home_logo), loadImg(m.away_logo), loadImg(m.league_logo)]);
    const A = teamTone(ih, m.home), B = teamTone(ia, m.away);
    if (Math.abs(A[0] - B[0]) < 25 && A[1] > 0.3 && B[1] > 0.3) B[2] = Math.max(0.18, B[2] - 0.18);
    const r = rng(hash(m.id) + variant * 7919);
    const keys = Object.keys(BG), key = model === "auto" ? keys[(hash(m.id) + variant) % keys.length] : model;
    BG[key](x, W, H, A, B, r, { h: ih, a: ia });
    const shade = x.createLinearGradient(0, H * 0.55, 0, H);
    shade.addColorStop(0, "rgba(0,0,0,0)"); shade.addColorStop(1, "rgba(0,0,0,.6)");
    x.fillStyle = shade; x.fillRect(0, 0, W, H);

    const u = W / 1080, L = LAYOUT[fmt];
    brandMark(x, W / 2, L.brand * u, 82 * u);
    // liga
    let y = L.league * u;
    const lg = m.league.toUpperCase();
    fit(x, lg, W - 260 * u, 34 * u, 700);
    const lw = x.measureText(lg).width + (il ? 70 * u : 0) + 60 * u;
    x.fillStyle = "rgba(0,0,0,.45)"; rr(x, W / 2 - lw / 2, y, lw, 70 * u, 35 * u); x.fill();
    if (il) { rr(x, W / 2 - lw / 2 + 22 * u, y + 11 * u, 48 * u, 48 * u, 10 * u); x.fillStyle = "#fff"; x.fill(); crest(x, il, W / 2 - lw / 2 + 46 * u, y + 35 * u, 40 * u); }
    x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(lg, W / 2 + (il ? 35 * u : 0), y + 37 * u);

    // escudos e nomes
    const cy = L.cy * u, cs = L.cs * u;
    crest(x, ih, W * 0.26, cy, cs, A, m.home, "rgba(0,0,0,.55)");
    crest(x, ia, W * 0.74, cy, cs, B, m.away, "rgba(0,0,0,.55)");
    x.save(); x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = 20;
    x.fillStyle = "#fff"; x.font = `900 italic ${120 * u}px Roboto, Arial`; x.fillText("X", W / 2, cy);
    x.restore();
    const ny = cy + cs / 2 + L.gap * u;
    x.save(); x.shadowColor = "rgba(0,0,0,.7)"; x.shadowBlur = 14; x.fillStyle = "#fff";
    for (const [name, cx] of [[m.home, 0.26], [m.away, 0.74]]) { fit(x, name.toUpperCase(), W * 0.44, L.name * u); x.fillText(name.toUpperCase(), W * cx, ny); }
    x.restore();

    // data e hora
    const w = when(m.starts_at), ty = L.ty * u, bw = 620 * u, bh = L.bh * u, k = L.bh / 150;
    x.fillStyle = "rgba(255,255,255,.96)"; rr(x, W / 2 - bw / 2, ty - bh / 2, bw, bh, 26 * u); x.fill();
    x.fillStyle = BRAND; rr(x, W / 2 - bw / 2, ty - bh / 2, bw * 0.46, bh, [26 * u, 0, 0, 26 * u]); x.fill();
    x.fillStyle = "#fff"; fit(x, w.day, bw * 0.4, 46 * u * k); x.fillText(w.day, W / 2 - bw / 2 + bw * 0.23, ty - 18 * u * k);
    x.font = `700 ${34 * u * k}px Roboto, Arial`; x.fillText(w.date, W / 2 - bw / 2 + bw * 0.23, ty + 32 * u * k);
    x.fillStyle = "#111"; x.font = `900 ${96 * u * k}px Roboto, Arial`; x.fillText(w.time, W / 2 + bw * 0.23, ty + 6 * u);

    // odds
    const odds = [["CASA", odd(m.odd_home)], ["EMPATE", odd(m.odd_draw)], ["FORA", odd(m.odd_away)]];
    if (odds.every(([, v]) => v)) {
      const oy = L.oy * u, ow = 250 * u, oh = L.oh * u, gap = 26 * u, ox = W / 2 - (ow * 3 + gap * 2) / 2, q = L.oh / 120;
      odds.forEach(([t, v], i) => {
        const bx = ox + i * (ow + gap);
        x.fillStyle = "rgba(0,0,0,.55)"; rr(x, bx, oy, ow, oh, 20 * u); x.fill();
        x.strokeStyle = "rgba(255,255,255,.25)"; x.lineWidth = 2; x.stroke();
        x.fillStyle = "rgba(255,255,255,.75)"; x.font = `700 ${26 * u * q}px Roboto, Arial`; x.fillText(t, bx + ow / 2, oy + 34 * u * q);
        x.fillStyle = "#ffd23f"; x.font = `900 ${52 * u * q}px Roboto, Arial`; x.fillText(v, bx + ow / 2, oy + 82 * u * q);
      });
    }

    // chamada e link
    const fy = L.fy * u, cw = 600 * u, ch = L.ch * u;
    x.save(); x.shadowColor = "rgba(0,0,0,.4)"; x.shadowBlur = 24;
    x.fillStyle = BRAND; rr(x, W / 2 - cw / 2, fy, cw, ch, ch / 2); x.fill(); x.restore();
    x.fillStyle = "#fff"; x.font = `900 ${46 * u * (L.ch / 100)}px Roboto, Arial`; x.fillText("APOSTE AGORA", W / 2, fy + ch / 2 + 2 * u);
    x.font = `700 ${38 * u}px Roboto, Arial`; x.fillText(SITE, W / 2, fy + ch + L.link * u);
    return key;
  }

  const caption = (m) => {
    const w = when(m.starts_at), o = [odd(m.odd_home), odd(m.odd_draw), odd(m.odd_away)];
    return `⚽ ${m.home} x ${m.away}\n🏆 ${m.league}\n🕒 ${w.day === "HOJE" ? "Hoje" : w.date}, ${w.time}`
      + (o.every(Boolean) ? `\n📊 Casa ${o[0]} | Empate ${o[1]} | Fora ${o[2]}` : "") + `\n👉 Aposte em https://${SITE}`;
  };

  // ---------- bilhetes ganhos ----------
  const brl = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const shortName = (p) => {
    const n = (p?.full_name || "").trim().split(/\s+/).filter(Boolean);
    if (n.length) return n[0][0].toUpperCase() + n[0].slice(1).toLowerCase() + (n.length > 1 ? ` ${n[n.length - 1][0].toUpperCase()}.` : "");
    return (p?.username || "cliente").slice(0, 3) + "***";
  };
  const MKT = { dnb: "Empate Anula", ht1x2: "1º Tempo", c1x2: "Escanteios", s1x2: "Chutes", t1x2: "Chutes no gol", btts: "Ambas Marcam", btts1: "Ambas Marcam 1º T", btts2: "Ambas Marcam 2º T" };
  const PXT = { ou: "gols", hto: "gols 1º T", gh: "gols casa", ga: "gols fora", co: "escanteios", ch: "escanteios casa", ca: "escanteios fora", k: "cartões", kh: "cartões casa", ka: "cartões fora", s: "chutes", t: "chutes no gol", sh: "chutes casa", sa: "chutes fora" };
  function selText(s) {
    const m = s.matches || {}, mk = s.market || "1x2", px = mk.replace(/\d+$/, "");
    if (mk === "bb") return "Criar Aposta";
    if (PXT[px] && /\d$/.test(mk)) return `${s.pick === "over" ? "Mais" : "Menos"} de ${(Number(mk.slice(px.length)) / 10).toLocaleString("pt-BR")} ${PXT[px]}`;
    if (mk === "dc") return { "1x": `${m.home} ou Empate`, x2: `Empate ou ${m.away}`, "12": `${m.home} ou ${m.away}` }[s.pick] || s.pick;
    const v = { home: m.home, away: m.away, draw: "Empate", yes: "Sim", no: "Não" }[s.pick] || s.pick;
    return MKT[mk] ? `${MKT[mk]}: ${v}` : v;
  }
  async function drawTicket(cv, b, fmt, model, variant) {
    const [W, H] = SIZES[fmt];
    cv.width = W; cv.height = H;
    const x = cv.getContext("2d"), u = W / 1080;
    await document.fonts.load("900 40px Roboto").catch(() => {});
    const sels = b.bet_selections || [];
    const logos = await Promise.all(sels.map((s) => Promise.all([loadImg(s.matches?.home_logo), loadImg(s.matches?.away_logo)])));
    const f = sels[0]?.matches || {}, A = teamTone(logos[0]?.[0], f.home || "a"), B = teamTone(logos[0]?.[1], f.away || "b");
    const r = rng(hash("b" + b.id) + variant * 7919);
    const keys = Object.keys(BG), key = model === "auto" ? keys[(hash("b" + b.id) + variant) % keys.length] : model;
    BG[key](x, W, H, A, B, r, { h: logos[0]?.[0], a: logos[0]?.[1] });
    x.fillStyle = "rgba(0,0,0,.35)"; x.fillRect(0, 0, W, H);
    // seleções: altura da linha se ajusta; se não couber, mostra "+ N seleções"; sobra de espaço vai para cima e para baixo
    const foot = (fmt === "story" ? 520 : fmt === "quad" ? 350 : 400) * u, pad = 60 * u, bw = W - pad * 2;
    const top0 = (fmt === "story" ? 90 : fmt === "quad" ? 30 : 50) * u, avail = H - top0 - 276 * u - foot;
    const rowH = Math.min(150 * u, Math.max(92 * u, avail / Math.max(1, sels.length)));
    const fitN = Math.max(1, Math.floor(avail / rowH)), show = sels.length > fitN ? sels.slice(0, fitN - 1) : sels;
    const off = Math.max(0, (avail - show.length * rowH - (show.length < sels.length ? rowH * 0.8 : 0)) / 2), top = top0 + off;
    brandMark(x, W / 2, top, 76 * u);
    let y = top + 116 * u;
    x.textAlign = "center"; x.textBaseline = "middle";
    x.save(); x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = 20; x.fillStyle = "#ffd23f";
    x.font = `900 italic ${(fmt === "quad" ? 74 : 92) * u}px Roboto, Arial`; x.fillText(b.status === "cashout" ? "CASHOUT PREMIADO" : "BILHETE PREMIADO", W / 2, y + 45 * u); x.restore();
    y += 100 * u;
    x.fillStyle = "#fff"; x.font = `700 ${34 * u}px Roboto, Arial`;
    x.fillText(`${shortName(b.profiles)} · ${sels.length > 1 ? `Múltipla de ${sels.length}` : "Simples"}`, W / 2, y + 20 * u);
    y += 60 * u;
    show.forEach((s, i) => {
      const ry = y + i * rowH, h = rowH - 14 * u, m = s.matches || {}, cs = Math.min(56 * u, h * 0.42), cy = ry + h / 2;
      x.fillStyle = "rgba(0,0,0,.55)"; rr(x, pad, ry, bw, h, 18 * u); x.fill();
      crest(x, logos[i][0], pad + 26 * u + cs / 2, cy - cs * 0.55, cs, A, m.home || "");
      crest(x, logos[i][1], pad + 26 * u + cs / 2, cy + cs * 0.55, cs, B, m.away || "");
      const tx = pad + 50 * u + cs, tw = bw - (tx - pad) - 230 * u, game = `${m.home} x ${m.away}`, st = selText(s);
      x.textAlign = "left";
      x.fillStyle = "rgba(255,255,255,.75)"; fit(x, game, tw, Math.min(28 * u, h * 0.24), 700); x.fillText(game, tx, ry + h * 0.3);
      x.fillStyle = "#fff"; fit(x, st, tw, Math.min(38 * u, h * 0.34)); x.fillText(st, tx, ry + h * 0.7);
      x.textAlign = "right"; x.fillStyle = "#ffd23f"; x.font = `900 ${44 * u}px Roboto, Arial`; x.fillText(Number(s.odd).toFixed(2), pad + bw - 90 * u, cy);
      const ok = s.status === "won", lost = s.status === "lost", open = s.status === "pending", kx = pad + bw - 46 * u;
      x.fillStyle = open ? "#ffb020" : ok ? "#1fbf5b" : lost ? "#e5484d" : "#8a8f98"; x.beginPath(); x.arc(kx, cy, 24 * u, 0, 7); x.fill();
      x.strokeStyle = "#fff"; x.lineWidth = 6 * u; x.lineCap = "round"; x.beginPath();
      if (open) { x.moveTo(kx, cy - 11 * u); x.lineTo(kx, cy); x.lineTo(kx + 8 * u, cy + 6 * u); } else if (ok) { x.moveTo(kx - 11 * u, cy); x.lineTo(kx - 3 * u, cy + 8 * u); x.lineTo(kx + 12 * u, cy - 9 * u); } else if (lost) { x.moveTo(kx - 9 * u, cy - 9 * u); x.lineTo(kx + 9 * u, cy + 9 * u); x.moveTo(kx + 9 * u, cy - 9 * u); x.lineTo(kx - 9 * u, cy + 9 * u); } else { x.moveTo(kx - 10 * u, cy); x.lineTo(kx + 10 * u, cy); }
      x.stroke();
    });
    if (show.length < sels.length) {
      x.textAlign = "center"; x.fillStyle = "#fff"; x.font = `700 ${32 * u}px Roboto, Arial`;
      x.fillText(`+ ${sels.length - show.length} seleções`, W / 2, y + show.length * rowH + rowH * 0.4);
    }
    // aposta, odd e prêmio
    const tot = Number(b.potential) / Number(b.stake), vy = H - foot + 30 * u - off, vw = (bw - 40 * u) / 3, vh = (fmt === "quad" ? 130 : 150) * u;
    [["APOSTA", brl(b.stake)], ["ODD", tot.toFixed(2)], [b.status === "cashout" ? "CASHOUT" : "PRÊMIO", brl(b.potential)]].forEach(([t, v], i) => {
      const bx = pad + i * (vw + 20 * u), hi = i === 2;
      x.fillStyle = hi ? "#1fbf5b" : "rgba(0,0,0,.6)"; rr(x, bx, vy, vw, vh, 20 * u); x.fill();
      x.textAlign = "center"; x.fillStyle = "rgba(255,255,255,.85)"; x.font = `700 ${26 * u}px Roboto, Arial`; x.fillText(t, bx + vw / 2, vy + 38 * u);
      x.fillStyle = hi ? "#fff" : "#ffd23f"; fit(x, v, vw - 24 * u, 50 * u); x.fillText(v, bx + vw / 2, vy + vh * 0.64);
    });
    const fy = vy + vh + (fmt === "quad" ? 30 : 50) * u, cw = 600 * u, ch = (fmt === "quad" ? 80 : 96) * u;
    x.fillStyle = BRAND; rr(x, W / 2 - cw / 2, fy, cw, ch, ch / 2); x.fill();
    x.fillStyle = "#fff"; x.textAlign = "center"; x.font = `900 ${42 * u}px Roboto, Arial`; x.fillText("APOSTE AGORA", W / 2, fy + ch / 2 + 2 * u);
    x.font = `700 ${36 * u}px Roboto, Arial`; x.fillText(SITE, W / 2, fy + ch + 46 * u);
    return key;
  }
  const ticketCaption = (b) => `🟢 GREEN NA REAL SPORTS!\n💰 ${brl(b.stake)} virou ${brl(b.potential)}${b.status === "cashout" ? " no cashout" : ""}\n`
    + (b.bet_selections || []).map((s) => `${s.status === "pending" ? "⏳" : s.status === "lost" ? "❌" : s.status === "won" ? "✅" : "➖"} ${s.matches?.home} x ${s.matches?.away}: ${selText(s)} @${Number(s.odd).toFixed(2)}`).join("\n")
    + `\n👉 Aposte em https://${SITE}`;

  // ---------- tela ----------
  async function art() {
    const { head } = window.RSadmin;
    main().innerHTML = head("Gerar arte") + `
      <div class="art">
        <div class="panel art-pick">
          <div class="tabs-sm" id="art-mode" style="margin-bottom:10px"><button class="chip active" data-m="games">Jogos</button><button class="chip" data-m="won">Ganhos e cashout</button></div>
          <div id="art-games-ui">
          <div class="filters">
            <input class="input" id="art-q" placeholder="Buscar time ou liga" style="flex:1;min-width:160px">
            <select class="input" id="art-day"><option value="0">Hoje</option><option value="1">Amanhã</option><option value="7">Próximos 7 dias</option></select>
          </div>
          <div class="art-bulk">
            <button class="btn btn-primary" id="art-all">Gerar todas das ligas principais</button>
            <div class="art-actions" id="art-bulk-out" hidden>
              <button class="btn btn-primary" id="art-sendall">${RS.icon("share")} Compartilhar todas</button>
              <button class="btn btn-outline" id="art-zip">Baixar .zip</button>
            </div>
            <small class="muted" id="art-bulk-msg">Brasileirão, Copa do Brasil, Libertadores, Champions, Premier, La Liga, Serie A, Bundesliga, Ligue 1… do dia escolhido acima.</small>
          </div>
          </div>
          <div id="art-list" class="art-list"><p class="muted">Carregando jogos…</p></div>
          <div class="art-bulk" id="art-won-ui" hidden>
            <div class="filters"><select class="input" id="art-wday"><option value="0">Hoje</option><option value="1">Ontem</option></select>
              <button class="btn btn-primary" id="art-wall" style="flex:1">Gerar todos os bilhetes do dia</button></div>
            <div class="art-actions" id="art-wbulk-out" hidden>
              <button class="btn btn-primary" id="art-wsend">${RS.icon("share")} Compartilhar todas</button>
              <button class="btn btn-outline" id="art-wzip">Baixar .zip</button>
            </div>
            <small class="muted" id="art-wbulk-msg">Ganhos e cashouts com lucro do dia escolhido.</small>
          </div>
          <div id="art-won" class="art-list" style="display:none"></div>
        </div>
        <div class="panel art-view">
          <div class="filters">
            <select class="input" id="art-fmt"><option value="feed">Post 4:5</option><option value="story">Status / Story 9:16</option><option value="quad">Quadrado 1:1</option></select>
            <select class="input" id="art-model">${MODELS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>
          </div>
          <div class="art-canvas"><canvas id="art-cv"></canvas><p class="muted" id="art-hint">Escolha um jogo para gerar a arte.</p></div>
          <div class="art-actions">
            <button class="btn btn-outline" id="art-var" disabled>${RS.icon("refresh")} Outra variação</button>
            <button class="btn btn-primary" id="art-share" disabled>${RS.icon("share")} Compartilhar</button>
            <button class="btn btn-outline" id="art-dl" disabled>Baixar imagem</button>
          </div>
          <label class="small muted" style="display:block;margin-top:12px">Texto para o grupo
            <textarea class="input" id="art-txt" rows="5" readonly></textarea></label>
          <button class="btn btn-outline" id="art-copy" disabled>${RS.icon("copy")} Copiar texto</button>
        </div>
      </div>`;
    const { data, error } = await sb.from("matches").select("id,league,home,away,starts_at,odd_home,odd_draw,odd_away,home_logo,away_logo,league_logo,status")
      .eq("status", "open").gt("starts_at", new Date().toISOString()).order("starts_at").limit(1500);
    if (error) { RS.$("#art-list").innerHTML = `<p class="empty">Erro: ${esc(error.message)}</p>`; return; }
    const games = data || [];
    let sel = null, variant = 0, mode = "games", selBet = null, won = null;
    const cv = RS.$("#art-cv");
    const list = () => {
      const q = RS.$("#art-q").value.trim().toLowerCase(), days = +RS.$("#art-day").value;
      const keys = new Set(Array.from({ length: days ? days : 1 }, (_, i) => when(new Date(Date.now() + (days === 1 ? 1 : i) * 864e5).toISOString()).dayKey));
      const rows = games.filter((g) => keys.has(when(g.starts_at).dayKey) && (!q || `${g.home} ${g.away} ${g.league}`.toLowerCase().includes(q))).slice(0, 300);
      RS.$("#art-list").innerHTML = rows.length ? rows.map((g) => {
        const w = when(g.starts_at);
        return `<button class="art-row${sel?.id === g.id ? " active" : ""}" data-g="${g.id}">
          <small>${esc(w.isToday ? "" : w.date + " · ")}${w.time} · ${esc(g.league)}</small>
          <span>${g.home_logo ? `<img src="${esc(g.home_logo)}" alt="">` : ""}${esc(g.home)} x ${esc(g.away)}${g.away_logo ? `<img src="${esc(g.away_logo)}" alt="">` : ""}</span></button>`;
      }).join("") : `<p class="empty">Nenhum jogo encontrado.</p>`;
    };
    const render = async () => {
      const cur = mode === "won" ? selBet : sel;
      for (const id of ["#art-var", "#art-share", "#art-dl", "#art-copy"]) RS.$(id).disabled = !cur;
      RS.$("#art-hint").hidden = !!cur;
      if (!cur) { cv.width = cv.height = 0; RS.$("#art-txt").value = ""; return; }
      if (mode === "won") await drawTicket(cv, cur, RS.$("#art-fmt").value, RS.$("#art-model").value, variant);
      else await draw(cv, cur, RS.$("#art-fmt").value, RS.$("#art-model").value, variant);
      RS.$("#art-txt").value = mode === "won" ? ticketCaption(cur) : caption(cur);
    };
    const slug = (g) => `real-sports-${g.home}-x-${g.away}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w-]+/g, "-").replace(/-+$/, "").toLowerCase();
    const fileName = () => (mode === "won" ? `real-sports-bilhete-${selBet.id}` : slug(sel)) + ".png";
    const blob = () => new Promise((ok) => cv.toBlob(ok, "image/png"));
    const download = async () => {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(await blob()), download: fileName() });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    RS.$("#art-list").onclick = (e) => {
      const b = e.target.closest("[data-g]"); if (!b) return;
      sel = games.find((g) => String(g.id) === b.dataset.g); variant = 0;
      RS.$$(".art-row", RS.$("#art-list")).forEach((r) => r.classList.toggle("active", r === b));
      render();
      if (matchMedia("(max-width: 900px)").matches) RS.$(".art-view").scrollIntoView({ behavior: "smooth" });
    };
    // todas as artes das ligas principais do dia escolhido
    let bulk = [];
    const bulkDays = () => {
      const days = +RS.$("#art-day").value;
      return new Set(Array.from({ length: days || 1 }, (_, i) => when(new Date(Date.now() + (days === 1 ? 1 : i) * 864e5).toISOString()).dayKey));
    };
    RS.$("#art-day").addEventListener("change", () => { bulk = []; RS.$("#art-bulk-out").hidden = true; });
    RS.$("#art-all").onclick = async (e) => {
      const btn = e.currentTarget, keys = bulkDays();
      const top = games.filter((g) => TOP.includes(g.league) && keys.has(when(g.starts_at).dayKey))
        .sort((a, b) => TOP.indexOf(a.league) - TOP.indexOf(b.league) || a.starts_at.localeCompare(b.starts_at));
      if (!top.length) { RS.toast("Nenhum jogo das ligas principais nesse dia", "error"); return; }
      btn.disabled = true; bulk = []; RS.$("#art-bulk-out").hidden = true;
      const c = document.createElement("canvas"), fmt = RS.$("#art-fmt").value, model = RS.$("#art-model").value;
      for (const [i, g] of top.entries()) {
        btn.textContent = `Gerando ${i + 1} de ${top.length}…`;
        await draw(c, g, fmt, model, 0);
        const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9));
        bulk.push(new File([b], `${String(i + 1).padStart(2, "0")}-${slug(g)}.jpg`, { type: "image/jpeg" }));
      }
      btn.disabled = false; btn.textContent = "Gerar todas das ligas principais";
      RS.$("#art-bulk-msg").textContent = `${bulk.length} artes prontas.`;
      RS.$("#art-bulk-out").hidden = false;
      RS.$("#art-sendall").hidden = !navigator.canShare?.({ files: bulk });
    };
    RS.$("#art-sendall").onclick = async () => {
      try { await navigator.share({ files: bulk }); } catch (err) { if (err.name !== "AbortError") RS.toast("Não deu para compartilhar todas; use Baixar .zip", "error"); }
    };
    RS.$("#art-zip").onclick = async () => {
      const files = await Promise.all(bulk.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(zip(files)), download: `real-sports-artes-${when(new Date().toISOString()).dayKey}.zip` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    };
    // bilhetes ganhos e cashouts com lucro dos clientes (sem contas da equipe)
    const wonQuery = () => sb.from("bets")
      .select("id,status,stake,total_odd,potential,cashout_amount,settled_at,profiles(full_name,username,is_admin,staff_role),bet_selections(market,pick,odd,status,matches(home,away,league,home_logo,away_logo))")
      .in("status", ["won", "cashout"]).order("settled_at", { ascending: false });
    const pickWon = (data) => (data || []).filter((b) => !b.profiles?.is_admin && !b.profiles?.staff_role
      && (b.status === "won" || Number(b.cashout_amount) > Number(b.stake)))
      .map((b) => (b.status === "cashout" ? { ...b, potential: b.cashout_amount } : b));
    const loadWon = async () => {
      const el = RS.$("#art-won");
      el.innerHTML = `<p class="muted">Carregando bilhetes…</p>`;
      const { data, error } = await wonQuery().limit(300);
      if (error) { el.innerHTML = `<p class="empty">Erro: ${esc(error.message)}</p>`; return; }
      won = pickWon(data).slice(0, 100);
      el.innerHTML = won.length ? won.map((b) => {
        const n = b.bet_selections.length, d = new Date(b.settled_at).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
        return `<button class="art-row" data-b="${b.id}"><small>${d} · ${esc(shortName(b.profiles))} · ${n} ${n > 1 ? "seleções" : "seleção"}</small>
          <span>${brl(b.stake)} → <b>${brl(b.potential)}</b>${b.status === "cashout" ? ` <em class="art-co">cashout</em>` : ""}</span></button>`;
      }).join("") : `<p class="empty">Nenhum bilhete ganho ou cashout com lucro ainda.</p>`;
    };
    RS.$("#art-mode").onclick = (e) => {
      const b = e.target.closest("[data-m]"); if (!b || b.dataset.m === mode) return;
      mode = b.dataset.m; variant = 0;
      RS.$$("#art-mode .chip").forEach((c) => c.classList.toggle("active", c === b));
      RS.$("#art-games-ui").hidden = mode === "won";
      RS.$("#art-won-ui").hidden = mode !== "won";
      RS.$("#art-list").style.display = mode === "won" ? "none" : "";
      RS.$("#art-won").style.display = mode === "won" ? "" : "none";
      if (mode === "won" && !won) loadWon();
      render();
    };
    // todas as artes dos bilhetes que bateram no dia escolhido
    let wbulk = [];
    const wkey = () => when(new Date(Date.now() - +RS.$("#art-wday").value * 864e5).toISOString()).dayKey;
    RS.$("#art-wday").onchange = () => { wbulk = []; RS.$("#art-wbulk-out").hidden = true; };
    RS.$("#art-wall").onclick = async (e) => {
      const btn = e.currentTarget;
      const k = wkey(), from = Date.parse(`${k.replace(/\//g, "-")}T00:00:00-03:00`);
      const { data, error } = await wonQuery().gte("settled_at", new Date(from).toISOString()).lt("settled_at", new Date(from + 864e5).toISOString()).limit(1000);
      if (error) { RS.toast("Erro: " + error.message, "error"); return; }
      const day = pickWon(data);
      if (!day.length) { RS.toast("Nenhum bilhete batido nesse dia", "error"); return; }
      btn.disabled = true; wbulk = []; RS.$("#art-wbulk-out").hidden = true;
      const c = document.createElement("canvas"), fmt = RS.$("#art-fmt").value, model = RS.$("#art-model").value;
      for (const [i, b] of day.entries()) {
        btn.textContent = `Gerando ${i + 1} de ${day.length}…`;
        await drawTicket(c, b, fmt, model, 0);
        const bl = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9));
        wbulk.push(new File([bl], `${String(i + 1).padStart(2, "0")}-real-sports-bilhete-${b.id}.jpg`, { type: "image/jpeg" }));
      }
      btn.disabled = false; btn.textContent = "Gerar todos os bilhetes do dia";
      RS.$("#art-wbulk-msg").textContent = `${wbulk.length} artes prontas.`;
      RS.$("#art-wbulk-out").hidden = false;
      RS.$("#art-wsend").hidden = !navigator.canShare?.({ files: wbulk });
    };
    RS.$("#art-wsend").onclick = async () => {
      try { await navigator.share({ files: wbulk }); } catch (err) { if (err.name !== "AbortError") RS.toast("Não deu para compartilhar todas; use Baixar .zip", "error"); }
    };
    RS.$("#art-wzip").onclick = async () => {
      const files = await Promise.all(wbulk.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(zip(files)), download: `real-sports-bilhetes-${wkey()}.zip` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    };
    RS.$("#art-won").onclick = (e) => {
      const b = e.target.closest("[data-b]"); if (!b) return;
      selBet = won.find((w) => String(w.id) === b.dataset.b); variant = 0;
      RS.$$(".art-row", RS.$("#art-won")).forEach((r) => r.classList.toggle("active", r === b));
      render();
      if (matchMedia("(max-width: 900px)").matches) RS.$(".art-view").scrollIntoView({ behavior: "smooth" });
    };
    RS.$("#art-q").oninput = list; RS.$("#art-day").onchange = list;
    RS.$("#art-fmt").onchange = render; RS.$("#art-model").onchange = render;
    RS.$("#art-var").onclick = () => { variant++; render(); };
    RS.$("#art-dl").onclick = download;
    RS.$("#art-share").onclick = async () => {
      const f = new File([await blob()], fileName(), { type: "image/png" });
      if (navigator.canShare?.({ files: [f] })) {
        try { await navigator.share({ files: [f] }); } catch { /* cancelado */ }
      } else download();
    };
    RS.$("#art-copy").onclick = async () => {
      try { await navigator.clipboard.writeText(RS.$("#art-txt").value); RS.toast("Texto copiado", "ok"); }
      catch { RS.$("#art-txt").select(); }
    };
    list();
  }

  window.RSmods = Object.assign(window.RSmods || {}, { art });
})();
