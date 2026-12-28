// =====================================================
//  rs-base.js — utilidades compartilhadas
// =====================================================
const RS = {
  // bilhete de cashout: badge verde se recebeu mais que apostou, vermelho se menos
  betBadge(b, label = "Cashout") {
    const c = Number(b.cashout_amount), s = Number(b.stake);
    return `<span class="badge b-cashout${c > s ? " co-gain" : c < s ? " co-loss" : ""}">${label}</span>`;
  },
  money(v) {
    return Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },
  date(d) {
    return new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  },
  $(sel, root = document) { return root.querySelector(sel); },
  $$(sel, root = document) { return [...root.querySelectorAll(sel)]; },
  esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },
  toast(msg, type = "info") {
    let box = document.getElementById("rs-toasts");
    if (!box) { box = document.createElement("div"); box.id = "rs-toasts"; document.body.appendChild(box); }
    const t = document.createElement("div");
    t.className = "rs-toast " + type;
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.classList.add("show"), 10);
    setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 3500);
  },
  // limpa a mensagem de erro que vem do banco
  err(e) {
    const m = (e && (e.message || e.error_description)) || "Erro inesperado";
    return m.replace(/^.*?:\s*/, "") || m;
  },
  async rpc(fn, args) {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(RS.err(error));
    return data;
  },
  async user() {
    const { data } = await sb.auth.getSession();
    return data.session?.user || null;
  },
  // CPF: só dígitos se os dígitos verificadores batem, senão null
  cpf(v) {
    const d = String(v || "").replace(/\D/g, "");
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return null;
    for (const k of [9, 10]) {
      let s = 0;
      for (let i = 0; i < k; i++) s += +d[i] * (k + 1 - i);
      if ((s * 10) % 11 % 10 !== +d[k]) return null;
    }
    return d;
  },
  phone(v) {
    const d = String(v || "").replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "");
    return /^[1-9][1-9]9\d{8}$/.test(d) ? d : null;
  },
  phoneMask: (v) => String(v || "").replace(/\D/g, "").replace(/^55(?=\d{11})/, "").slice(0, 11).replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d{1,4})$/, "$1-$2"),
  cpfMask: (v) => String(v || "").replace(/\D/g, "").slice(0, 11).replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2"),
  async profile() {
    const u = await RS.user();
    if (!u) return null;
    const { data } = await sb.from("profiles").select("*").eq("id", u.id).single();
    return data;
  },
  async requireLogin() {
    const u = await RS.user();
    if (!u) { location.href = "login.html"; return null; }
    return u;
  },
  // avisa o cabeçalho para recarregar o saldo
  refreshBalance() { document.dispatchEvent(new Event("rs:balance")); },
  // troca o conteúdo mexendo só no que mudou: imagens iguais (escudos) não recarregam nem piscam
  morph(el, html) {
    const t = document.createElement("template");
    t.innerHTML = html;
    const sync = (a, b) => {
      const an = [...a.childNodes], bn = [...b.childNodes];
      bn.forEach((n, i) => {
        const o = an[i];
        if (!o) a.appendChild(n);
        else if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) a.replaceChild(n, o);
        else if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; }
        else {
          [...o.attributes].forEach((x) => { if (!n.hasAttribute(x.name)) o.removeAttribute(x.name); });
          [...n.attributes].forEach((x) => { if (o.getAttribute(x.name) !== x.value) o.setAttribute(x.name, x.value); });
          sync(o, n);
        }
      });
      for (let i = an.length - 1; i >= bn.length; i--) an[i].remove();
    };
    sync(el, t.content);
  },
  GROUP_URL: "https://chat.whatsapp.com/FFYhCKoOJAvCrsWQIyOcnf",
  modal(html) {
    const wrap = document.createElement("div");
    wrap.className = "rs-modal";
    wrap.innerHTML = `<div class="rs-modal-box"><button class="rs-modal-x" aria-label="Fechar">×</button>${html}</div>`;
    wrap.addEventListener("click", (e) => { if (e.target === wrap || e.target.classList.contains("rs-modal-x")) wrap.remove(); });
    document.body.appendChild(wrap);
    return wrap;
  },
};
window.RS = RS;

// Abas simples: botões com data-tab="id" mostram a seção #id
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  const group = b.closest("[data-tabs]") || document;
  RS.$$("[data-tab]", group).forEach((x) => x.classList.toggle("active", x === b));
  RS.$$(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== b.dataset.tab));
  document.dispatchEvent(new CustomEvent("rs:tab", { detail: b.dataset.tab }));
});

// Ícones (SVG próprios, traço)
RS.ICONS = {
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M2 20h20"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  back: '<path d="M9 14l-4-4 4-4"/><path d="M5 10h9a5 5 0 0 1 0 10h-3"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 17l-5-5 5-5M5 12h11"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  week: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M7 14h3M14 14h3M7 17h3"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>',
  fire: '<path d="M12 22c4 0 7-2.8 7-6.8 0-3.6-2.4-6-4.3-8.4-.4 2-1.4 3.2-2.7 3.9.2-3.4-1.3-6.4-4-8.7.2 3.4-1.6 5.6-3.1 7.6C3.9 11.3 5 13.6 5 15.2 5 19.2 8 22 12 22z"/><path d="M12 22c-1.7 0-3-1.2-3-2.9 0-1.8 1.6-3 3-4.6 1.4 1.6 3 2.8 3 4.6 0 1.7-1.3 2.9-3 2.9z"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  gift: '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v8h14v-8M12 8v13M12 8c-1-3-5-4-5-1s5 1 5 1zm0 0c1-3 5-4 5-1s-5 1-5 1z"/>',
  headset: '<path d="M4 14v-2a8 8 0 0116 0v2"/><rect x="3" y="14" width="4" height="6" rx="1"/><rect x="17" y="14" width="4" height="6" rx="1"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  home: '<path d="M3 11l9-8 9 8M5 9v12h14V9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  live: '<circle cx="12" cy="12" r="3"/><path d="M6.3 6.3a8 8 0 000 11.4M17.7 6.3a8 8 0 010 11.4"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="15" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="M12 8l3.8 2.8-1.5 4.4H9.7l-1.5-4.4zM12 3v5M15.8 10.8l4.8-1.6M14.3 15.2l2.9 4.1M9.7 15.2l-2.9 4.1M8.2 10.8L3.4 9.2"/>',
  chip: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 3v4.5M12 16.5V21M3 12h4.5M16.5 12H21M5.6 5.6l3.2 3.2M15.2 15.2l3.2 3.2M18.4 5.6l-3.2 3.2M8.8 15.2l-3.2 3.2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  trash: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>',
  card: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M16 13h2M3 10h18"/>',
  id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.5-1.5 1.5-2 3-2s2.5.5 3 2M14 10h4M14 13h4"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4zM10 20a2 2 0 004 0"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  msg: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
};
RS.icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${RS.ICONS[n] || ""}</svg>`;

// Contato do suporte (whatsapp só números com DDI). O robô (Edge Function support-bot) atende quem está logado.
RS.SUPPORT = { whatsapp: "5561982701338", email: "" };
RS.support = async () => {
  const { whatsapp, email } = RS.SUPPORT, wa = `https://wa.me/${whatsapp}`;
  const human = (href = wa, t = "Falar com atendente no WhatsApp") => `<a class="btn btn-green w-full sp-wa" target="_blank" rel="noopener" href="${RS.esc(href)}">${t}</a>`;
  const u = await RS.user();
  if (!u) {
    RS.modal(`<h3>Suporte</h3><p class="muted">Entre na sua conta para o atendente virtual ver seus depósitos, saques e bilhetes.</p>
      ${human()}${email ? `<a class="btn btn-outline w-full" style="margin-top:8px" href="mailto:${email}">${email}</a>` : ""}`);
    return;
  }
  const hist = JSON.parse(sessionStorage.getItem("rs-sp") || "[]");
  const m = RS.modal(`<div class="sp"><h3>Suporte</h3><p class="muted small">Atendente virtual. Se não resolver, fale com a equipe no WhatsApp.</p>
    <div class="sp-log" aria-live="polite"></div>
    <div class="sp-chips">${["Meu saque não caiu", "Meu depósito não caiu", "Por que perdi meu último bilhete?", "Como uso meu bônus?"].map((t) => `<button type="button" class="sp-chip">${t}</button>`).join("")}</div>
    <form class="sp-form"><input class="input" name="q" maxlength="800" autocomplete="off" placeholder="Escreva sua dúvida" aria-label="Sua dúvida"><button class="btn btn-primary" aria-label="Enviar">Enviar</button></form>
    <div class="sp-foot">${human()}</div></div>`);
  m.classList.add("sp-modal");
  const log = RS.$(".sp-log", m), form = RS.$(".sp-form", m), input = form.q;
  const bubble = (x) => `<div class="sp-msg sp-${x.role}">${RS.esc(x.text).replace(/\n/g, "<br>")}${x.wa ? human(x.wa.replace(/wa\.me\/\d+/, `wa.me/${whatsapp}`), "Falar no WhatsApp") : ""}</div>`;
  const draw = () => {
    log.innerHTML = bubble({ role: "bot", text: `Oi! Sou o atendente virtual da Real Sports. Posso ver seus depósitos, saques, bilhetes e bônus. Como posso ajudar?` }) + hist.map(bubble).join("");
    log.scrollTop = log.scrollHeight;
  };
  draw();
  const send = async (q) => {
    q = q.trim();
    if (!q || form.dataset.busy) return;
    form.dataset.busy = "1";
    hist.push({ role: "user", text: q });
    input.value = "";
    draw();
    log.insertAdjacentHTML("beforeend", `<div class="sp-msg sp-bot sp-typing"><i></i><i></i><i></i></div>`);
    log.scrollTop = log.scrollHeight;
    const { data, error } = await sb.functions.invoke("support-bot", { body: { messages: hist.map(({ role, text }) => ({ role, text })) } });
    const r = !error && data?.answer ? data : { answer: "Não consegui responder agora. Fale com a nossa equipe no WhatsApp.", escalate: true, whatsapp: wa };
    hist.push({ role: "bot", text: r.answer, wa: r.escalate ? r.whatsapp || wa : "" });
    while (hist.length > 24) hist.shift();
    sessionStorage.setItem("rs-sp", JSON.stringify(hist));
    delete form.dataset.busy;
    if (r.escalate) RS.$(".sp-foot", m).innerHTML = human(r.whatsapp || wa);
    draw();
  };
  form.onsubmit = (e) => { e.preventDefault(); send(input.value); };
  RS.$$(".sp-chip", m).forEach((b) => (b.onclick = () => send(b.textContent)));
  input.focus();
};
// "O que podemos melhorar?": o jogador escreve e a equipe lê em Admin → Sugestões
RS.feedback = (round) => {
  if (round) localStorage.setItem("rs-fb-round", String(round));
  const m = RS.modal(`<h3>O que podemos melhorar?</h3>
    <p class="muted small">Conta pra gente o que você mudaria na Real Sports: apostas, odds, cassino, depósito e saque, app… Lemos todas as mensagens.</p>
    <form id="fb-f"><textarea class="input" id="fb-txt" rows="5" maxlength="2000" required placeholder="Escreva sua sugestão"></textarea>
      <button class="btn btn-primary w-full">Enviar sugestão</button></form>`);
  RS.$("#fb-f", m).onsubmit = async (e) => {
    e.preventDefault();
    const b = RS.$("button", e.target);
    b.disabled = true;
    try {
      await RS.rpc("send_feedback", { p_body: RS.$("#fb-txt", m).value });
      m.remove();
      RS.toast("Obrigado! Sua sugestão foi enviada.", "ok");
    } catch (err) { RS.toast(err.message, "error"); b.disabled = false; }
  };
};
RS.refer = async () => {
  const u = await RS.user();
  if (!u) { location.href = "login.html"; return; }
  const ref = await RS.rpc("my_referrals").catch(() => null);
  const url = `${location.origin}/login.html?ref=${ref?.code || u.id.slice(0, 8)}`;
  const prize = ref?.reward ? RS.money(ref.reward) : "";
  const text = `Bora apostar comigo na Real Sports! Cria sua conta pelo meu link: ${url}`;
  const m = RS.modal(`<h3>${prize ? `Convide e ganhe ${prize}` : "Indique um amigo"}</h3>
    <p class="muted">${prize ? `Para cada amigo que criar conta pelo seu link, depositar ${RS.money(ref.min || 10)} e apostar ${RS.money(ref.min || 10)}, você ganha ${prize} de bônus.` : "Envie seu link para amigos criarem conta na Real Sports."}</p>
    ${ref ? `<p class="muted small">Convidados: <b>${ref.invited}</b> · com depósito: <b>${ref.qualified}</b> · ganho: <b>${RS.money(ref.earned)}</b></p>` : ""}
    <input class="input" readonly value="${url}">
    <a class="btn btn-green w-full" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">Enviar pelo WhatsApp</a>
    <button class="btn btn-primary w-full" id="ref-copy">${navigator.share ? "Compartilhar link" : "Copiar link"}</button>
    <button class="btn btn-outline w-full" id="ref-rank" style="margin-top:8px">Ranking da semana: freebet para os 3 primeiros</button>`);
  RS.$("#ref-rank", m)?.addEventListener("click", () => { m.remove(); RS.ranking(); });
  RS.$("#ref-copy", m).onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: "Real Sports", text });
      else { await navigator.clipboard.writeText(url); RS.toast("Link copiado!", "ok"); }
    } catch { /* cancelado */ }
  };
};

// Ranking semanal de indicação: os 3 que mais trouxerem amigos com depósito na semana ganham freebet
RS.ranking = async () => {
  const r = await RS.rpc("referral_ranking").catch(() => null);
  if (!r) { RS.refer(); return; }
  const pr = r.prizes || [], fim = new Date(r.end);
  const medal = (p) => `<i class="rk-pos rk-p${p}">${p}º</i>`;
  const row = (x, extra) => `<li class="${x.me ? "rk-me" : ""}">${medal(x.pos)}<span>${RS.esc(x.name)}${x.me ? " (você)" : ""}</span>
    <b>${x.friends} ${x.friends === 1 ? "amigo" : "amigos"}</b>${extra || (pr[x.pos - 1] && x.friends >= r.min_friends ? `<em>${RS.money(pr[x.pos - 1])}</em>` : "")}</li>`;
  const m = RS.modal(`<h3>Ranking da semana</h3>
    <p class="muted small">Os 3 que mais trouxerem amigos até domingo ganham freebet:
      ${pr.map((v, i) => `<b>${i + 1}º ${RS.money(v)}</b>`).join(" · ")}.
      Conta o amigo que criar conta pelo seu link nesta semana e depositar ${RS.money(r.min_deposit)} ou mais.
      Para ganhar, precisa de pelo menos ${r.min_friends} amigos. Fecha domingo, ${new Date(fim - 864e5).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, às 23h59.</p>
    ${r.top.length ? `<ol class="rk-list">${r.top.map((x) => row(x)).join("")}</ol>` : `<p class="muted">Ninguém pontuou ainda nesta semana. Convide agora e saia na frente!</p>`}
    ${r.me && r.me.pos > 10 ? `<p class="small">Você está em <b>${r.me.pos}º</b> com <b>${r.me.friends}</b> ${r.me.friends === 1 ? "amigo" : "amigos"}.</p>` : ""}
    ${r.last.length ? `<p class="muted small rk-last-t">Ganhadores da semana passada</p><ol class="rk-list rk-last">${r.last.map((x) => row(x, `<em>${RS.money(x.prize)}</em>`)).join("")}</ol>` : ""}
    <button class="btn btn-green w-full" id="rk-inv">${r.logged ? "Convidar amigos" : "Entrar para convidar"}</button>`);
  RS.$("#rk-inv", m).onclick = () => { m.remove(); RS.refer(); };
};

// bolão de placar exato: 1 jogo por bolão, entrada fixa, prêmio dividido entre quem acertar
RS.pool = async () => {
  const [list, u] = await Promise.all([RS.rpc("pools_list").catch(() => null), RS.user()]);
  const old = RS.$(".pl-modal");
  if (old) old.remove();
  if (!list?.length) { RS.toast("Nenhum bolão aberto agora. Fique de olho!", "info"); return; }
  list.sort((x, y) => x.done - y.done || new Date(x.starts_at) - new Date(y.starts_at) || y.entry - x.entry);
  const hora = (d) => new Date(d).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const logo = (x) => (x ? `<img src="${RS.esc(x)}" alt="" onerror="this.remove()">` : "");
  const card = (p) => {
    const mine = p.mine.length ? `<p class="pl-mine">Seus palpites: ${p.mine.map((m) => `<b class="${m.prize > 0 ? "pl-hit" : ""}">${m.h} x ${m.a}</b>`).join(" ")}</p>` : "";
    let foot;
    if (p.can_join) {
      foot = u ? `<form class="pl-form" data-pool="${p.id}">
          <input class="input" name="h" type="number" inputmode="numeric" min="0" max="20" required placeholder="0" aria-label="Gols ${RS.esc(p.home)}">
          <span>x</span>
          <input class="input" name="a" type="number" inputmode="numeric" min="0" max="20" required placeholder="0" aria-label="Gols ${RS.esc(p.away)}">
          <button class="btn btn-green">${p.free_ticket ? "Dar palpite grátis" : `Entrar por ${RS.money(p.entry)}`}</button></form>
          ${p.free_ticket ? `<p class="pl-free">🎁 Você tem 1 palpite grátis neste bolão.</p>` : p.free_promo ? `<p class="pl-free">🎁 Deposite ${RS.money(p.free_min)} ou mais e ganhe 1 palpite grátis neste bolão.</p>` : ""}
          ${p.mine.length ? `<p class="muted small">Você pode dar até ${p.max_entries} palpites diferentes.</p>` : ""}`
        : `<a class="btn btn-green w-full" href="login.html">Entrar para participar</a>${p.free_promo ? `<p class="pl-free">🎁 Deposite ${RS.money(p.free_min)} ou mais e ganhe 1 palpite grátis neste bolão.</p>` : ""}`;
    } else if (p.status === "settled") {
      foot = `<p class="pl-res">Placar final <b>${p.score_home} x ${p.score_away}</b> · ${p.winners
        ? `${p.winners} ${p.winners === 1 ? "palpite certo" : "palpites certos"}, ${RS.money(p.prize_each)} cada${p.winner_names?.length ? `<br><small>Ganhadores: ${p.winner_names.map(RS.esc).join(", ")}</small>` : ""}`
        : "ninguém acertou, o prêmio acumulou para o próximo bolão"}</p>`;
    } else if (p.status === "canceled") {
      foot = `<p class="pl-res">Bolão cancelado. As entradas voltaram para o saldo.</p>`;
    } else {
      foot = `<p class="pl-res">Entradas encerradas${p.m_status === "live" && p.live_home != null ? ` · ao vivo <b>${p.live_home} x ${p.live_away}</b>` : " · aguardando o fim do jogo"}</p>`;
    }
    return `<div class="pl-card${p.done ? " pl-done" : ""}">
      <div class="pl-top"><small>${RS.esc(p.league || "")} · ${hora(p.starts_at)}</small><i class="pl-tag">Entrada ${RS.money(p.entry)}</i></div>
      <div class="pl-match"><span>${logo(p.home_logo)}${RS.esc(p.home)}</span><em>x</em><span>${RS.esc(p.away)}${logo(p.away_logo)}</span></div>
      <div class="pl-prize"><small>${p.status === "settled" ? "Prêmio" : p.guaranteed > 0 && p.prize <= p.guaranteed ? "Prêmio garantido" : "Prêmio atual"}${p.carry > 0 ? " (com acumulado)" : ""}</small><b>${p.prize > 0 || p.status !== "open" ? RS.money(p.prize) : "Sobe a cada palpite"}</b>
        <small>${p.players} ${p.players === 1 ? "participante" : "participantes"} · ${p.entries} ${p.entries === 1 ? "palpite" : "palpites"}</small></div>
      ${mine}${foot}</div>`;
  };
  const m = RS.modal(`<h3>Bolão</h3>
    <p class="muted small">Acerte o placar exato do jogo (tempo normal). O prêmio é dividido entre quem acertar.
      Se ninguém acertar, o prêmio acumula para o próximo bolão do mesmo valor (o prêmio garantido não acumula). As entradas fecham quando o jogo começa.</p>
    ${list.map(card).join("")}`);
  m.classList.add("pl-modal");
  m.addEventListener("submit", async (e) => {
    const f = e.target.closest(".pl-form");
    if (!f) return;
    e.preventDefault();
    const p = list.find((x) => x.id === +f.dataset.pool), h = +f.h.value, a = +f.a.value;
    if (!p || !(h >= 0 && h <= 20 && a >= 0 && a <= 20)) return;
    if (!confirm(`Confirmar palpite ${p.home} ${h} x ${a} ${p.away} ${p.free_ticket ? "(grátis)" : `por ${RS.money(p.entry)}`}?`)) return;
    const btn = RS.$("button", f);
    btn.disabled = true;
    try {
      const r = await RS.rpc("pool_join", { p_pool: p.id, p_home: h, p_away: a });
      RS.toast(`Palpite ${r?.free ? "grátis " : ""}${h} x ${a} registrado. Boa sorte!`, "ok");
      RS.refreshBalance();
      RS.pool();
    } catch (err) { RS.toast(err.message, "error"); btn.disabled = false; }
  });
};

// convite ao bolão depois da aposta: aposta com time de bolão aberto sempre chama aquele bolão; senão, 1 vez por sessão o mais barato
RS.poolNudge = async (teams = []) => {
  const key = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const bet = new Set(teams.map(key));
  const generic = !sessionStorage.getItem("rs-pool-nudge");
  if (!bet.size && !generic) return;
  const list = ((await RS.rpc("pools_list").catch(() => null)) || []).filter((x) => x.can_join);
  const order = (x, y) => x.mine.length - y.mine.length || y.free_ticket - x.free_ticket || x.entry - y.entry;
  let p = list.filter((x) => bet.has(key(x.home)) || bet.has(key(x.away))).sort(order)[0];
  if (!p && generic) {
    p = list.filter((x) => !x.mine.length).sort(order)[0];
    if (p) sessionStorage.setItem("rs-pool-nudge", "1");
  }
  if (!p) return;
  RS.$(".pl-nudge")?.remove();
  const el = document.createElement("div");
  el.className = "pl-nudge";
  el.innerHTML = `<button class="pl-nudge-x" aria-label="Fechar">×</button>
    <b>🏆 Bolão ${RS.esc(p.home)} x ${RS.esc(p.away)}</b>
    <span>Prêmio de ${RS.money(p.prize)}. ${p.free_ticket ? "Seu palpite é grátis!" : `Entre por ${RS.money(p.entry)}.`}</span>
    <button class="btn btn-green sm pl-nudge-go">${p.free_ticket ? "Dar palpite grátis" : "Dar meu palpite"}</button>`;
  document.body.appendChild(el);
  const close = () => el.remove();
  RS.$(".pl-nudge-x", el).onclick = close;
  RS.$(".pl-nudge-go", el).onclick = () => { close(); RS.pool(); };
  setTimeout(close, 15000);
};

// guarda indicação (?ref=) e afiliado (?aff=) para enviar no cadastro
(() => {
  const q = new URLSearchParams(location.search);
  const ref = (q.get("ref") || "").toLowerCase(), aff = (q.get("aff") || "").toLowerCase();
  if (/^[0-9a-f]{8}$/.test(ref)) localStorage.setItem("rs-ref", ref);
  if (/^[a-z0-9_-]{3,30}$/.test(aff)) {
    localStorage.setItem("rs-aff", aff);
    if (sessionStorage.getItem("rs-aff-click") !== aff && window.sb) {
      sessionStorage.setItem("rs-aff-click", aff);
      sb.rpc("track_aff_click", { p_code: aff }).then(() => {}, () => {});
    }
  }
})();
