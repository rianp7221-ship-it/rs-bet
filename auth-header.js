// =====================================================
//  auth-header.js — cabeçalho, menu da conta, painel da conta, depósito e saque
//  Coloque <header id="rs-header"></header> em qualquer página.
// =====================================================
(async () => {
  const el = document.getElementById("rs-header");
  if (!el) return;
  const page = location.pathname.split("/").pop() || "index.html";
  let me = null;
  const nameOf = (p) => p.username || (p.email || "").split("@")[0];
  const initial = (p) => (nameOf(p) || "?").trim()[0];
  const navLink = (href, txt, key) => `<a href="${href}" data-nav="${key}">${txt}</a>`;

  // contas criadas antes do CPF obrigatório: completa CPF e nome antes de continuar
  function askIdentity(p) {
    if (document.getElementById("id-form")) return;
    const m = RS.modal(`<h3>Complete seu cadastro</h3><p class="muted small">Para continuar, complete seus dados.${p.cpf ? "" : " O CPF precisa ser o mesmo da conta bancária do saque e só o suporte corrige depois."}</p>
      <form id="id-form">
        ${p.full_name ? "" : `<label>Nome completo<input name="n" class="input" maxlength="120" autocomplete="name" required></label>`}
        ${p.cpf ? "" : `<label>CPF<input name="c" class="input" inputmode="numeric" maxlength="14" placeholder="000.000.000-00" required></label>`}
        ${p.phone ? "" : `<label>Celular com WhatsApp<input name="ph" class="input" type="tel" inputmode="numeric" maxlength="15" placeholder="(00) 00000-0000" autocomplete="tel-national" required></label>`}
        <button class="btn btn-green w-full" style="margin-top:12px">Salvar</button></form>`);
    m.querySelector(".rs-modal-x").remove();
    m.addEventListener("click", (e) => { if (e.target === m) e.stopImmediatePropagation(); }, true);
    const f = RS.$("#id-form", m);
    if (f.c) f.c.oninput = () => (f.c.value = RS.cpfMask(f.c.value));
    if (f.ph) f.ph.oninput = () => (f.ph.value = RS.phoneMask(f.ph.value));
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (f.c && !RS.cpf(f.c.value)) { RS.toast("CPF inválido", "error"); return; }
      if (f.n && !/\S+\s+\S+/.test(f.n.value.trim())) { RS.toast("Informe seu nome completo", "error"); return; }
      if (f.ph && !RS.phone(f.ph.value)) { RS.toast("Celular inválido. Use DDD + número, ex.: (64) 99999-9999", "error"); return; }
      try {
        if (f.c || f.n) await RS.rpc("set_my_identity", { p_cpf: f.c ? f.c.value : null, p_name: f.n ? f.n.value : null });
        if (f.ph) await RS.rpc("set_my_phone", { p_phone: f.ph.value });
        m.remove(); RS.toast("Cadastro completo.", "ok");
      } catch (err) { RS.toast(RS.err(err), "error"); }
    };
  }

  let fbTimer = 0;
  async function render() {
    me = await RS.profile();
    listen();
    el.innerHTML = `
      <div class="hdr">
        <a href="index.html" class="logo" aria-label="Real Sports"><img class="logo-mark" src="/icons/rs-mark.png" alt="RS" width="68" height="38"><span class="logo-word">Real<em>Sports</em></span></a>
        <nav class="hdr-nav">
          ${navLink("index.html#sports", "Apostas esportivas", "sports")}
          ${navLink("index.html#proximos", "Próximos jogos", "proximos")}
          ${navLink("index.html#casino", "Cassino", "casino")}
          ${me ? navLink("index.html#history", "Minhas apostas", "history") : ""}
          ${me?.is_admin || me?.staff_role ? `<a href="admin.html" class="${page === "admin.html" ? "active" : ""}">Admin</a>` : ""}
        </nav>
        <div class="hdr-right${me ? " logged" : ""}">
          <button class="icon-btn hide-xs" id="hdr-search" aria-label="Buscar">${RS.icon("search")}</button>
          ${me ? `
            <button class="icon-btn hide-xs" id="hdr-bell" aria-label="Notificações" style="position:relative">${RS.icon("bell")}<i class="bell-dot" id="bell-dot" hidden></i></button>
            <button class="balance" id="hdr-bal"><small>Saldo</small><b id="hdr-balance">${RS.money(me.balance)}</b></button>
            <button class="btn btn-green" id="btn-deposit">Depositar</button>
            <button class="avatar" id="hdr-avatar" aria-label="Minha conta">${RS.esc(initial(me))}</button>`
          : `<a class="btn btn-hdr-out" href="login.html?cadastro">Cadastre-se</a><a class="btn btn-green" href="login.html">Entrar</a>`}
        </div>
      </div>`;
    markNav();
    el.querySelector(".logo").onclick = (e) => {
      if (!document.getElementById("lside") || !matchMedia("(max-width: 1000px)").matches) return;
      e.preventDefault();
      document.body.classList.toggle("menu-open");
    };
    RS.$("#hdr-search").onclick = search;
    drawerAcct();
    if (page === "index.html") setTimeout(groupInvite, 1500);
    if (!me) return;
    if (me.blocked) RS.toast("Sua conta está bloqueada. Fale com o suporte.", "error");
    if ((!me.cpf || !me.full_name || !me.phone) && page !== "admin.html") askIdentity(me);
    // a cada "Perguntar de novo" no admin a rodada sobe e a janela abre mais uma vez
    if (page === "index.html" && !me.blocked && !fbTimer)
      fbTimer = setTimeout(async () => {
        const round = await RS.rpc("feedback_round").catch(() => 0);
        const seen = +localStorage.getItem("rs-fb-round") || (localStorage.getItem("rs-fb-asked2") ? 1 : 0);
        if (round > seen && !document.querySelector(".rs-modal")) RS.feedback(round);
      }, 20000);
    RS.$("#btn-deposit").onclick = () => panel("overview");
    RS.$("#hdr-bal").onclick = () => panel("overview");
    RS.$("#hdr-avatar").onclick = togglePop;
    RS.$("#hdr-bell").onclick = showNotifications;
    bell();
    popups();
    pushSync();
    setTimeout(pushAsk, 8000);
    if (!sessionStorage.getItem("rs-login-logged")) {
      sessionStorage.setItem("rs-login-logged", "1");
      sb.rpc("log_login", { p_fingerprint: await fingerprint() }).then(() => {});
    }
  }

  // ---------- menu lateral da conta (celular) ----------
  function drawerAcct() {
    document.getElementById("lacct")?.remove();
    const nav = document.querySelector("#lside .lnav");
    if (!nav || !me) return;
    const grp = (ic, t, items) => `<details class="la-grp"><summary>${RS.icon(ic)}<span>${t}</span></summary>
      ${items.map(([k, l]) => `<button data-la="${k}">${l}</button>`).join("")}</details>`;
    const d = document.createElement("div");
    d.id = "lacct";
    d.className = "lacct";
    d.innerHTML = `<div class="la-who"><span class="avatar">${RS.esc(initial(me))}</span><div><b>${RS.esc(nameOf(me))}</b><small id="la-bal">${RS.money(me.balance)}</small></div></div>
      <button class="la-item" data-la="overview">${RS.icon("grid")}<span>Visão Geral</span></button>
      ${grp("card", "Transações", [["deposit", "Depositar"], ["withdraw", "Sacar"], ["tx", "Histórico de transações"]])}
      ${grp("clock", "Histórico", [["h:bets", "Apostas esportivas"], ["h:casino", "Cassino"]])}
      ${grp("user", "Perfil", [["data", "Dados pessoais"], ["security", "Login & Segurança"], ["betcfg", "Configurações de apostas"], ["limits", "Proteção do jogador"], ["kyc", "Processo de verificação"]])}
      <button class="la-item" data-la="notif">${RS.icon("bell")}<span>Notificações</span></button>
      <button class="la-item" data-la="feedback">${RS.icon("msg")}<span>Enviar sugestão</span></button>
      <button class="la-item" data-la="privacy">${RS.icon("lock")}<span>Definições de privacidade</span></button>
      <button class="la-out" data-la="logout">Sair ${RS.icon("logout")}</button>`;
    nav.before(d);
    d.onclick = async (e) => {
      const a = e.target.closest("[data-la]")?.dataset.la;
      if (!a) return;
      document.body.classList.remove("menu-open");
      if (a === "deposit" || a === "withdraw") moneyModal(a);
      else if (a.startsWith("h:")) {
        location.hash = "#history";
        setTimeout(() => document.querySelector(`[data-hist="${a.slice(2)}"]`)?.click(), 50);
      } else if (a === "logout") logout();
      else if (a === "notif") showNotifications();
      else panel(a);
    };
  }

  // identificador do aparelho (hash de características do navegador) para detectar multi-contas
  async function fingerprint() {
    const raw = [navigator.userAgent, navigator.language, screen.width + "x" + screen.height, screen.colorDepth,
      Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.hardwareConcurrency, navigator.platform].join("|");
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
  }

  // ---------- notificações ----------
  async function bell() {
    if (!me) return;
    const { count } = await sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", me.id).is("read_at", null);
    const d = RS.$("#bell-dot");
    if (d) d.hidden = !count;
  }
  // grupo de clientes no WhatsApp: abre ao entrar no site, uma vez por dia, até o cliente tocar em Entrar no grupo
  function groupInvite() {
    const key = RS.GROUP_URL.split("/").pop();
    if (localStorage.getItem("rs-grupo") === key || +localStorage.getItem("rs-grupo-x") > Date.now() - 864e5 || document.querySelector(".rs-modal")) return;
    const m = RS.modal(`<div class="grp-pop"><span class="grp-ic">${RS.icon("msg")}</span><h3>Novo grupo de clientes</h3>
      <p>Nosso grupo no WhatsApp mudou. Entre no novo para receber os bilhetes do dia, novidades e avisos da Real Sports.</p>
      <a class="btn btn-green w-full grp-go" href="${RS.GROUP_URL}" target="_blank" rel="noopener">Entrar no grupo</a></div>`);
    m.addEventListener("click", (e) => { if (e.target === m || e.target.classList.contains("rs-modal-x")) localStorage.setItem("rs-grupo-x", Date.now()); }, true);
    RS.$(".grp-go", m).onclick = () => { localStorage.setItem("rs-grupo", key); m.remove(); };
  }
  // avisos marcados "na tela" no admin: abrem sozinhos, um por vez, até o cliente tocar em Entendi
  async function popups() {
    if (!me || document.querySelector(".ntf-pop")) return;
    const { data } = await sb.from("notifications").select("id, title, body").eq("user_id", me.id).eq("popup", true).is("read_at", null).order("created_at").limit(1);
    const n = data?.[0];
    if (!n) return;
    const m = RS.modal(`<h3>${RS.esc(n.title)}</h3>${n.body ? `<p style="white-space:pre-line">${RS.esc(n.body)}</p>` : ""}
      <button class="btn btn-green w-full" style="margin-top:12px">Entendi</button>`);
    m.classList.add("ntf-pop");
    m.querySelector(".rs-modal-x").remove();
    m.addEventListener("click", (e) => { if (e.target === m) e.stopImmediatePropagation(); }, true);
    RS.$(".btn", m).onclick = async () => {
      await sb.rpc("notification_seen", { p_id: n.id });
      m.remove();
      bell();
      popups();
    };
  }
  async function showNotifications() {
    const { data } = await sb.from("notifications").select("*").eq("user_id", me.id).order("created_at", { ascending: false }).limit(30);
    const m = RS.modal(`<div class="ntf-head"><h3>Notificações</h3>${data?.length ? '<button class="btn btn-outline btn-sm" id="ntf-clear">Limpar</button>' : ""}</div>
      <div id="ntf-push"></div>
      <div id="ntf-list">${data?.length ? data.map((n) => `<div class="mb-item" style="display:block"><b>${RS.esc(n.title)}</b>${n.read_at ? "" : ' <span class="badge b-pending">nova</span>'}
      <small>${RS.date(n.created_at)}</small>${n.body ? `<p style="margin:6px 0 0">${RS.esc(n.body)}</p>` : ""}</div>`).join("") : `<p class="muted">Nenhuma notificação.</p>`}</div>`);
    pushBox(RS.$("#ntf-push", m));
    const clr = RS.$("#ntf-clear", m);
    if (clr) clr.onclick = async () => {
      clr.disabled = true;
      const { error } = await sb.rpc("clear_notifications");
      if (error) { clr.disabled = false; RS.toast(RS.err(error), "error"); return; }
      clr.remove();
      RS.$("#ntf-list", m).innerHTML = `<p class="muted">Nenhuma notificação.</p>`;
      bell();
    };
    await sb.rpc("mark_notifications_read");
    bell();
  }

  // ---------- notificação no celular (Web Push: mensagens/promoções do admin) ----------
  const VAPID = "BKQmjx1ShVxbJsvoTY4wf-nbxZjrHExznwGqcHd_XUuYqD-WAryIa1H19MUDueBKhA7kO6-ngT4jyyybOIJYvkE";
  const pushOk = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const iosBrowser = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches && !navigator.standalone;
  const swReg = () => navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready);
  const b64key = (k) => {
    const raw = atob((k + "=".repeat((4 - (k.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };
  async function pushSave(sub) {
    const j = sub.toJSON();
    const { error } = await sb.rpc("push_subscribe", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    if (error) throw error;
  }
  async function pushOn() {
    if (await Notification.requestPermission() !== "granted") throw new Error("Notificações bloqueadas. Libere nas configurações do navegador.");
    const reg = await swReg();
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64key(VAPID) });
    await pushSave(sub);
  }
  async function pushOff() {
    if (!pushOk()) return;
    const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
    const sub = await reg?.pushManager.getSubscription().catch(() => null);
    if (!sub) return;
    await sb.rpc("push_unsubscribe", { p_endpoint: sub.endpoint }).then(() => {}, () => {});
    await sub.unsubscribe().catch(() => {});
  }
  async function pushActive() {
    if (!pushOk() || Notification.permission !== "granted") return false;
    const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
    return !!(await reg?.pushManager.getSubscription().catch(() => null));
  }
  // aparelho já autorizado: liga a inscrição à conta que entrou agora
  async function pushSync() {
    if (await pushActive()) {
      const reg = await navigator.serviceWorker.getRegistration();
      pushSave(await reg.pushManager.getSubscription()).catch(() => {});
    }
  }
  async function pushBox(box) {
    if (!box) return;
    if (iosBrowser()) {
      box.innerHTML = `<div class="ntf-push"><b>Receba avisos no iPhone</b><small>Toque em Compartilhar e depois em "Adicionar à Tela de Início". Abra o Real Sports pelo ícone e ative aqui.</small></div>`;
      return;
    }
    if (!pushOk()) return;
    const on = await pushActive();
    box.innerHTML = `<div class="ntf-push"><div><b>Notificações no celular</b><small>${on ? "Ativadas neste aparelho." : Notification.permission === "denied" ? "Bloqueadas. Libere nas configurações do navegador." : "Receba promoções e avisos mesmo com o site fechado."}</small></div>
      <button class="btn btn-sm ${on ? "btn-outline" : "btn-green"}" id="ntf-push-b">${on ? "Desativar" : "Ativar"}</button></div>`;
    RS.$("#ntf-push-b", box).onclick = async (e) => {
      e.target.disabled = true;
      try {
        if (on) await pushOff(); else await pushOn();
        RS.toast(on ? "Notificações desativadas." : "Notificações ativadas!", "ok");
      } catch (err) { RS.toast(RS.err(err), "error"); }
      pushBox(box);
    };
  }
  function pushAsk() {
    if (!pushOk() || iosBrowser() || Notification.permission !== "default" || localStorage.rsPushAsk || document.querySelector(".push-ask")) return;
    const d = document.createElement("div");
    d.className = "push-ask";
    d.innerHTML = `<span>${RS.icon("bell")}</span><div><b>Ative as notificações</b><small>Receba promoções e bônus no celular.</small></div>
      <button class="btn btn-green btn-sm" data-y>Ativar</button><button class="icon-btn" data-n aria-label="Agora não">×</button>`;
    d.onclick = async (e) => {
      if (!e.target.closest("[data-y],[data-n]")) return;
      localStorage.rsPushAsk = 1;
      d.remove();
      if (e.target.closest("[data-y]")) {
        try { await pushOn(); RS.toast("Notificações ativadas!", "ok"); } catch (err) { RS.toast(RS.err(err), "error"); }
      }
    };
    document.body.appendChild(d);
  }
  async function logout(scope) {
    if (scope === "global") await sb.rpc("push_unsubscribe_all").then(() => {}, () => {});
    await pushOff();
    await sb.auth.signOut(scope ? { scope } : undefined);
    location.href = "index.html";
  }

  function markNav() {
    const h = location.hash.slice(1) || "sports";
    RS.$$("[data-nav]", el).forEach((a) => a.classList.toggle("active", page === "index.html" && a.dataset.nav === h));
  }
  addEventListener("hashchange", markNav);
  document.addEventListener("rs:tab", () => setTimeout(markNav, 0));

  function search() {
    if (!window.RSsports) { location.href = "index.html#sports"; return; }
    const m = RS.modal(`<h3>Buscar</h3><p class="muted">Time ou campeonato</p>
      <input class="input" id="q" placeholder="Ex.: Flamengo, Palmeiras" autocomplete="off"><button class="btn btn-primary w-full" id="q-go">Buscar</button>`);
    const go = () => { window.RSsports.search(RS.$("#q", m).value); m.remove(); };
    RS.$("#q-go", m).onclick = go;
    RS.$("#q", m).onkeydown = (e) => { if (e.key === "Enter") go(); };
    RS.$("#q", m).focus();
  }

  // ---------- menu da conta ----------
  function togglePop() {
    const old = RS.$(".acct-pop");
    if (old) { old.remove(); return; }
    const d = document.createElement("div");
    d.className = "acct-pop";
    const item = (a, ic, t) => `<button data-a="${a}">${RS.icon(ic)}<span>${t}</span><i>›</i></button>`;
    d.innerHTML = `
      <div class="acct-who"><span class="avatar">${RS.esc(initial(me))}</span><div><b>${RS.esc(nameOf(me))}</b><small>ID ${RS.esc(String(me.id).slice(0, 8))}</small></div></div>
      <div class="acct-bal2"><div><small>Saldo total</small><b id="pop-balance">${RS.money(me.balance)}</b></div><button class="icon-btn" data-a="refresh" aria-label="Atualizar saldo">${RS.icon("refresh")}</button></div>
      <div class="acct-grid"><button class="btn btn-outline" data-a="withdraw">Sacar</button><button class="btn btn-green" data-a="deposit">Depositar</button></div>
      <nav class="acct-menu">${item("overview", "grid", "Minha conta")}${item("tx", "card", "Transações")}${item("bets", "receipt", "Minhas apostas")}${item("bonus", "gift", "Bônus")}
        ${item("wheel", "star", "Roleta da Sorte")}<a class="acct-group" href="${RS.GROUP_URL}" target="_blank" rel="noopener">${RS.icon("msg")}<span>Grupo de clientes no WhatsApp</span><i>›</i></a>${item("refer", "share", "Indique e ganhe")}${item("data", "user", "Dados pessoais")}${item("security", "key", "Login & Segurança")}
        ${item("limits", "lock", "Jogo responsável")}${item("support", "headset", "Suporte")}${item("feedback", "msg", "Enviar sugestão")}</nav>
      ${me.is_admin || me.staff_role ? `<a class="btn btn-primary" href="admin.html" style="margin:8px 0">Painel Admin</a>` : ""}
      <button class="acct-out" data-a="logout">${RS.icon("logout")} Sair</button>`;
    RS.$(".hdr-right", el).appendChild(d);
    d.onclick = async (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (!a) return;
      if (a === "refresh") { RS.refreshBalance(); RS.toast("Saldo atualizado.", "ok"); return; }
      d.remove();
      if (a === "refer") RS.refer();
      if (a === "feedback") RS.feedback();
      if (a === "panel") panel("data");
      if (a === "data") panel("data");
      if (a === "pass") resetPass();
      if (a === "support") RS.support();
      if (a === "feedback") RS.feedback();
      if (a === "logout") logout();
      if (a === "deposit" || a === "withdraw") moneyModal(a);
      if (a === "wheel") { if (window.RSwheel) window.RSwheel(); else location.href = "index.html"; }
      if (a === "bets") { const t = document.querySelector('[data-tabs] [data-tab="history"]'); if (t) t.click(); else location.href = "index.html#history"; }
      if (a !== "data" && TABS[a]) panel(a);
    };
  }
  document.addEventListener("click", (e) => {
    const p = RS.$(".acct-pop");
    if (p && !p.contains(e.target) && !e.target.closest("#hdr-avatar")) p.remove();
  });

  async function resetPass() {
    const { error } = await sb.auth.resetPasswordForEmail(me.email, { redirectTo: location.origin + "/login.html" });
    RS.toast(error ? RS.err(error) : "Enviamos para o seu e-mail um link para trocar a senha.", error ? "error" : "ok");
  }

  // ---------- painel da conta ----------
  const TX_ST = { pending: "Pendente", done: "Concluída", rejected: "Recusada" };
  const txRow = (t) => `<div class="mb-item"><div>${RS.esc(t.description || t.type)}<small>${RS.date(t.created_at)} · ${TX_ST[t.status] || t.status}${t.pix_key ? " · PIX " + RS.esc(t.pix_key) : ""}</small>
    ${t.type === "deposit" && t.status === "pending" && t.provider_id && new Date(t.expires_at) > new Date() ? `<button class="btn sm btn-outline" data-ap="pix:${t.id}:${t.amount}">Ver PIX</button>` : ""}</div>
    <b class="${t.amount >= 0 ? "pos" : "neg"}">${RS.money(t.amount)}</b></div>`;
  const TABS = { overview: ["grid", "Visão geral"], tx: ["card", "Transações"], data: ["user", "Dados pessoais"], security: ["key", "Login & Segurança"],
    betcfg: ["receipt", "Configurações de apostas"], limits: ["lock", "Proteção do jogador"], kyc: ["id", "Processo de verificação"], bonus: ["gift", "Bônus"], privacy: ["lock", "Privacidade"] };
  const TX_NAME = { deposit: "Depósito", withdraw: "Saque", bet: "Aposta", win: "Prêmio", cashout: "Cash out", casino_bet: "Aposta cassino", casino_win: "Prêmio cassino", adjust: "Ajuste", bonus: "Bônus", bet_refund: "Reembolso", pool: "Bolão", pool_win: "Prêmio bolão", pool_refund: "Bolão devolvido" };
  const txCard = (t) => `<div class="tx-card">
      <div class="tx-h"><span class="tx-ic ${t.amount >= 0 ? "in" : "out"}">${RS.icon(t.amount >= 0 ? "wallet" : "back")}</span>
        <div><b>${TX_NAME[t.type] || RS.esc(t.type)}</b><small>${t.type === "deposit" || t.type === "withdraw" ? "Pix" : RS.esc(t.description || "")}</small></div>
        ${t.status && t.status !== "done" ? `<span class="badge b-${t.status}">${TX_ST[t.status] || t.status}</span>` : ""}</div>
      <div class="tx-r"><span>ID</span><span>${t.id}<button class="icon-btn" data-copy="${t.id}" aria-label="Copiar ID">${RS.icon("copy")}</button></span></div>
      <div class="tx-r"><span>Data</span><span>${RS.date(t.created_at)}</span></div>
      ${t.pix_key ? `<div class="tx-r"><span>Chave PIX</span><span>${RS.esc(t.pix_key)}</span></div>` : ""}
      <div class="tx-r tx-v"><span>Valor</span><b class="${t.amount >= 0 ? "pos" : "neg"}">${RS.money(t.amount)}</b></div>
      ${t.type === "deposit" && t.status === "pending" && t.provider_id && new Date(t.expires_at) > new Date() ? `<button class="btn sm btn-outline w-full" data-ap="pix:${t.id}:${t.amount}">Ver PIX</button>` : ""}
    </div>`;

  const AP_GROUPS = [["Carteira", ["overview", "tx", "bonus"]], ["Conta", ["data", "security", "kyc", "privacy"]], ["Apostas e jogo responsável", ["betcfg", "limits"]]];
  function panel(tab) {
    RS.$(".acct-panel")?.remove();
    const w = document.createElement("div");
    w.className = "acct-panel";
    w.innerHTML = `<div class="ap-box">
      <div class="ap-head"><button class="icon-btn ap-menu" data-side aria-label="Menu da conta">${RS.icon("menu")}</button><span id="ap-title"></span>
        <button class="icon-btn" data-x aria-label="Fechar">${RS.icon("x")}</button></div>
      <div class="ap-main"><nav class="ap-side"><div class="ap-who"><span class="avatar">${RS.esc(initial(me))}</span><div><b>${RS.esc(nameOf(me))}</b><small>ID ${RS.esc(String(me.id).slice(0, 8))}</small></div></div>
        ${AP_GROUPS.map(([g, ks]) => `<small class="ap-g">${g}</small>${ks.map((k) => `<button data-t="${k}">${RS.icon(TABS[k][0])}<span>${TABS[k][1]}</span></button>`).join("")}`).join("")}
        <button class="ap-out" data-ap="logout">${RS.icon("logout")}<span>Sair</span></button></nav>
        <div class="ap-body" id="ap-body"></div></div></div>`;
    document.body.appendChild(w);
    let cur = tab;
    async function show(k) {
      cur = k;
      RS.$$("[data-t]", w).forEach((b) => b.classList.toggle("active", b.dataset.t === k));
      RS.$("#ap-title", w).textContent = TABS[k][1];
      const body = RS.$("#ap-body", w);
      const p = await RS.profile();
      if (!p) { w.remove(); return; }
      if (k === "overview") {
        const { data: deps } = await sb.from("transactions").select("*").eq("user_id", p.id).eq("type", "deposit")
          .order("created_at", { ascending: false }).limit(5);
        const q = (k, ic, t) => `<button ${k === "bets" ? 'data-ap="bets"' : `data-t="${k}"`}>${RS.icon(ic)}<span>${t}</span></button>`;
        body.innerHTML = `<div class="ap-hero"><div class="ap-hero-top"><span>Olá, <b>${RS.esc(nameOf(p))}</b></span><button class="icon-btn" data-ap="refresh" aria-label="Atualizar">${RS.icon("refresh")}</button></div>
            <small>Saldo total</small><b class="ap-hero-v">${RS.money(p.balance)}</b>
            <div class="ap-hero-row"><div><small>Disponível para apostar</small><b>${RS.money(p.balance)}</b></div><div><small>Disponível para saque</small><b>${RS.money(p.balance)}</b></div></div>
            <div class="ap-btns"><button class="btn ap-wd" data-ap="withdraw">Sacar</button><button class="btn btn-green" data-ap="deposit">Depositar</button></div></div>
          <div class="ap-quick">${q("tx", "card", "Transações")}${q("bonus", "gift", "Bônus")}${q("bets", "receipt", "Minhas apostas")}${q("kyc", "id", "Verificação")}</div>
          <button class="bz-wheel" data-ap="wheel"><span class="bz-wi">🎡</span><span><b>Roleta da Sorte</b><small>Gire todo dia e ganhe apostas e rodadas grátis</small></span><i>Girar</i></button>
          <h3 class="ap-sub">Últimos depósitos</h3>
          <div class="ap-card ap-list">${deps?.length ? deps.map(txRow).join("") : `<p class="muted">Nenhum depósito ainda.</p>`}</div>`;
      }
      if (k === "tx") {
        body.innerHTML = `<div class="tx-top"><b>${RS.money(p.balance)}</b><button class="btn btn-green" data-ap="deposit">Depósito</button></div>
          <input class="input" id="tx-q" inputmode="numeric" placeholder="Procurar por ID da transação">
          <div class="tx-filters"><select class="input" id="tx-days"><option value="7">Últimos 7 dias</option><option value="30" selected>Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option><option value="365">Últimos 12 meses</option></select>
            <select class="input" id="tx-type"><option value="">Todos os tipos</option><option value="deposit">Depósitos</option><option value="withdraw">Saques</option>
            <option value="bet,win,cashout">Apostas esportivas</option><option value="pool,pool_win,pool_refund">Bolão</option><option value="casino_bet,casino_win">Cassino</option><option value="bonus,adjust">Bônus e ajustes</option></select></div>
          <div id="tx-list"><p class="muted">Carregando…</p></div>`;
        const list = async () => {
          const id = RS.$("#tx-q", body).value.replace(/\D/g, ""), types = RS.$("#tx-type", body).value;
          let q = sb.from("transactions").select("*").eq("user_id", p.id).order("created_at", { ascending: false }).limit(100);
          if (id) q = q.eq("id", Number(id));
          else {
            q = q.gte("created_at", new Date(Date.now() - Number(RS.$("#tx-days", body).value) * 864e5).toISOString());
            if (types) q = q.in("type", types.split(","));
          }
          const { data } = await q;
          RS.$("#tx-list", body).innerHTML = data?.length ? data.map(txCard).join("") : `<p class="muted">Nenhuma movimentação nesse filtro.</p>`;
        };
        RS.$("#tx-days", body).onchange = RS.$("#tx-type", body).onchange = list;
        let tq; RS.$("#tx-q", body).oninput = () => { clearTimeout(tq); tq = setTimeout(list, 400); };
        list();
      }
      if (k === "security") {
        body.innerHTML = `<div class="ap-card"><h3>Login & Segurança</h3>
          <div class="ap-field"><label>E-mail de acesso</label><input class="input" readonly value="${RS.esc(p.email || "")}"></div>
          <div class="ap-field"><label>Último acesso</label><input class="input" readonly value="${p.last_login_at ? RS.date(p.last_login_at) : "—"}"></div>
          <p class="muted small" style="margin-bottom:10px">Sua conexão com o site é criptografada (HTTPS). Use uma senha só sua e não compartilhe seu acesso.</p>
          <button class="btn btn-outline w-full" data-ap="pass" style="margin-bottom:8px">${RS.icon("key")} Trocar senha</button>
          <button class="btn btn-outline w-full" data-ap="logout-all">Sair de todos os aparelhos</button></div>`;
      }
      if (k === "betcfg") {
        const def = localStorage.getItem("rs-def-stake") || "", ask = localStorage.getItem("rs-co-confirm") !== "0";
        body.innerHTML = `<div class="ap-card"><h3>Configurações de apostas</h3>
          <div class="ap-field"><label>Valor padrão da aposta no bilhete (R$)</label><input class="input" id="cfg-stake" inputmode="decimal" placeholder="Em branco = sem valor padrão" value="${RS.esc(def)}"></div>
          <label class="check" style="margin:10px 0"><input type="checkbox" id="cfg-co" ${ask ? "checked" : ""}> Pedir confirmação antes do cash out</label>
          <button class="btn btn-dark w-full" id="cfg-save">Salvar</button>
          <p class="muted small" style="margin-top:8px">Fica salvo neste aparelho.</p></div>`;
        RS.$("#cfg-save", body).onclick = () => {
          const v = RS.$("#cfg-stake", body).value.replace(",", ".").trim();
          if (v && !(Number(v) > 0)) { RS.toast("Valor inválido.", "error"); return; }
          if (v) localStorage.setItem("rs-def-stake", v); else localStorage.removeItem("rs-def-stake");
          localStorage.setItem("rs-co-confirm", RS.$("#cfg-co", body).checked ? "1" : "0");
          RS.toast("Configurações salvas.", "ok");
        };
      }
      if (k === "privacy") {
        body.innerHTML = `<div class="ap-card"><h3>Definições de privacidade</h3>
          <p class="muted small" style="margin-bottom:10px">Seus dados são usados só para operar sua conta, cumprir a lei (LGPD) e prevenir fraudes. Documentos de verificação ficam em armazenamento privado.</p>
          <button class="btn btn-outline w-full" data-ap="export" style="margin-bottom:8px">Baixar meus dados</button>
          <button class="btn btn-outline w-full" data-ap="delete">Pedir exclusão da conta</button></div>`;
      }
      if (k === "limits") {
        const { data: l } = await sb.from("user_limits").select("*").eq("user_id", p.id).maybeSingle();
        const v = (x) => (l?.[x] != null ? l[x] : "");
        body.innerHTML = `<div class="ap-card"><h3>Seus limites</h3>
          <p class="muted small" style="margin-bottom:10px">Diminuir vale na hora. Aumentar ou remover só vale depois de 24 h. Deixe em branco para não ter limite.</p>
          <form id="lim-f">
            <div class="ap-field"><label>Depósito por dia (R$)</label><input class="input" name="dd" type="number" min="0" step="1" value="${v("deposit_day")}"></div>
            <div class="ap-field"><label>Depósito por semana (R$)</label><input class="input" name="dw" type="number" min="0" step="1" value="${v("deposit_week")}"></div>
            <div class="ap-field"><label>Depósito por mês (R$)</label><input class="input" name="dm" type="number" min="0" step="1" value="${v("deposit_month")}"></div>
            <div class="ap-field"><label>Perda máxima por dia (R$)</label><input class="input" name="ld" type="number" min="0" step="1" value="${v("loss_day")}"></div>
            ${l?.pending ? `<p class="small" style="color:var(--gold);margin-bottom:10px">Mudança agendada para ${RS.date(l.pending_at)}.</p>` : ""}
            <button class="btn btn-dark w-full">Salvar limites</button></form></div>
          <div class="ap-card"><h3>Pausa (autoexclusão)</h3>
            ${l?.self_excluded_until && new Date(l.self_excluded_until) > new Date() ? `<p>Sua conta está em pausa até <b>${RS.date(l.self_excluded_until)}</b>.</p>` : `
            <p class="muted small" style="margin-bottom:10px">Durante a pausa você não consegue apostar nem depositar. Não dá para cancelar antes do fim.</p>
            <select class="input" id="lim-ex"><option value="1">24 horas</option><option value="7">7 dias</option><option value="30">30 dias</option><option value="180">6 meses</option></select>
            <button class="btn btn-outline danger w-full" id="lim-ex-go">Pausar minha conta</button>`}</div>`;
        const num = (x) => (x === "" ? null : Number(x));
        RS.$("#lim-f", w).onsubmit = async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.target));
          try {
            const r = await RS.rpc("set_my_limits", { p_deposit_day: num(f.dd), p_deposit_week: num(f.dw), p_deposit_month: num(f.dm), p_loss_day: num(f.ld), p_exclude_days: null });
            RS.toast(Object.keys(r.em_24h || {}).length ? "Limites salvos. Os aumentos valem em 24 h." : "Limites salvos.", "ok");
            show("limits");
          } catch (err) { RS.toast(err.message, "error"); }
        };
        RS.$("#lim-ex-go", w)?.addEventListener("click", async () => {
          const d = Number(RS.$("#lim-ex", w).value);
          if (!confirm("Tem certeza? A pausa não pode ser cancelada.")) return;
          try { await RS.rpc("set_my_limits", { p_deposit_day: num(v("deposit_day")), p_deposit_week: num(v("deposit_week")), p_deposit_month: num(v("deposit_month")), p_loss_day: num(v("loss_day")), p_exclude_days: d }); RS.toast("Conta pausada.", "ok"); show("limits"); }
          catch (err) { RS.toast(err.message, "error"); }
        });
      }
      if (k === "bonus") {
        const now = new Date().toISOString();
        const [{ data: bs }, { data: rw }, ref, wh] = await Promise.all([sb.from("user_bonuses").select("*").eq("user_id", p.id).order("created_at", { ascending: false }).limit(30),
          sb.from("user_rewards").select("*").eq("user_id", p.id).order("created_at", { ascending: false }).limit(50),
          RS.rpc("my_referrals").catch(() => null), RS.rpc("wheel_status").catch(() => null)]);
        const ST = { aguardando_deposito: "Aguardando depósito", ativo: "Ativo", concluido: "Liberado", expirado: "Expirado", cancelado: "Cancelado", usado: "Usado", disponivel: "Disponível", em_uso: "Em uso" };
        const url = `${location.origin}/login.html?ref=${ref?.code || p.id.slice(0, 8)}`;
        const live = (r) => ["disponivel", "em_uso"].includes(r.status) && r.expires_at > now;
        const left = (d) => { const ms = new Date(d) - Date.now(), h = Math.floor(ms / 36e5);
          return h >= 48 ? `${Math.floor(h / 24)} dias` : h >= 1 ? `${h} h` : `${Math.max(1, Math.floor(ms / 6e4))} min`; };
        const card = (o) => `<div class="bz-card ${o.cls}"><div class="bz-ic">${RS.icon(o.ic)}</div><div class="bz-main">
            <b>${o.title}</b><small>${o.sub}</small>${o.prog || ""}
            <div class="bz-foot">${o.exp ? `<span class="bz-exp">${RS.icon("clock")} Expira em ${o.exp}</span>` : `<span class="bz-st">${o.st || ""}</span>`}${o.btns || ""}</div>
            <details class="bz-terms"><summary>Termos e condições</summary><p>${o.terms}</p></details></div></div>`;
        const rwCard = (r) => {
          const on = live(r), src = r.source?.startsWith("roleta") ? "Roleta da Sorte" : "Promoção";
          if (r.kind === "freebet") return card({ ic: "gift", cls: "bz-fb", title: `Aposta grátis ${RS.money(r.amount)}`, sub: `${src} · odd mínima ${(+r.min_odd).toFixed(2)}`,
            exp: on && left(r.expires_at), st: on ? "" : ST[r.status], btns: on ? `<button class="btn btn-green sm" data-fbuse="${r.id}">Usar agora</button>` : "",
            terms: `Vale para um bilhete simples ou múltiplo com jogos que ainda não começaram e odd total mínima de ${(+r.min_odd).toFixed(2)}. O valor da aposta grátis não volta: se o bilhete ganhar, você recebe só o lucro, direto no saldo e sem rollover. Não tem cashout. Uso único, válida até ${RS.date(r.expires_at)}.` });
          const started = r.status === "em_uso" && r.spins_left < r.spins;
          return card({ ic: "chip", cls: "bz-fs", title: `${r.spins} rodadas grátis`, sub: r.status === "em_uso" ? `${r.spins_left} de ${r.spins} restantes · ${RS.esc(r.game_name || "")} · ganho ${RS.money(r.won)}`
              : r.status === "usado" ? `Ganho: ${RS.money(r.won)}${r.game_name ? " · " + RS.esc(r.game_name) : ""}` : src,
            exp: on && left(r.expires_at), st: on ? "" : ST[r.status],
            btns: on ? (started ? `<button class="btn btn-green sm" data-fsgo="${RS.esc(r.game_id)}">Continuar</button>` : `<button class="btn btn-green sm" data-fspick="${r.id}">Escolher jogo</button>`) : "",
            terms: `Escolha 1 jogo da lista. As rodadas aparecem dentro do jogo com a aposta já definida e não descontam do seu saldo; quando acabarem, o jogo volta a usar o saldo. O que ganhar vai direto para o saldo, sem rollover, até ${RS.money(r.max_win)} no total. Válidas até ${RS.date(r.expires_at)}.` });
        };
        const bnCard = (b) => { const on = ["ativo", "aguardando_deposito"].includes(b.status), pct = b.wager_required > 0 ? Math.min(100, Math.round((b.wagered / b.wager_required) * 100)) : 100;
          return card({ ic: "star", cls: "bz-bn", title: `Bônus ${RS.money(b.amount)}`, sub: b.status === "aguardando_deposito" ? "Faça um depósito para ativar" : `Rollover · odd mínima ${(+b.min_odd).toFixed(2)}`,
            prog: b.status === "ativo" ? `<div class="bz-bar"><i style="width:${pct}%"></i></div><small class="muted">${RS.money(b.wagered)} de ${RS.money(b.wager_required)} apostados</small>` : "",
            exp: on && b.expires_at && left(b.expires_at), st: on ? "" : ST[b.status], btns: on ? `<button class="btn sm btn-outline danger" data-bx="${b.id}">Cancelar</button>` : "",
            terms: "O saque fica liberado depois de apostar o valor do rollover. Apostas esportivas só contam com a odd mínima do bônus; no cassino toda aposta conta. Cancelar retira o valor do bônus do saldo." }); };
        const avail = [...(rw || []).filter(live).map(rwCard), ...(bs || []).filter((b) => b.status === "aguardando_deposito").map(bnCard)];
        const active = (bs || []).filter((b) => b.status === "ativo").map(bnCard);
        const hist = [...(rw || []).filter((r) => !live(r)), ...(bs || []).filter((b) => !["ativo", "aguardando_deposito"].includes(b.status))]
          .sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map((x) => (x.kind === "freebet" || x.kind === "freespins" ? rwCard(x) : bnCard(x)));
        const list = (id, arr, empty, on) => `<div class="bz-list${on ? "" : " hidden"}" data-bzl="${id}">${arr.length ? arr.join("") : `<p class="muted center small bz-empty">${empty}</p>`}</div>`;
        const whTxt = !wh?.on ? "" : wh.spun ? `Você já girou hoje: ${RS.esc(wh.label)}` : wh.dep ? "Seu giro de hoje está liberado!" : "Faça seu primeiro depósito e gire grátis todo dia";
        body.innerHTML = `${wh?.on ? `<button class="bz-wheel" data-bzw><span class="bz-wi">🎡</span><span><b>Roleta da Sorte</b><small>${whTxt}</small></span><i>${wh.spun ? "Ver" : "Girar"}</i></button>` : ""}
          <div class="ap-card"><h3>Código promocional</h3>
            <form id="cp-f" style="display:flex;gap:8px"><input class="input" name="c" placeholder="Digite o código" required style="text-transform:uppercase"><button class="btn btn-dark">Resgatar</button></form></div>
          <div class="bz-tabs"><button data-bz="a" class="active">Disponíveis${avail.length ? ` <i>${avail.length}</i>` : ""}</button><button data-bz="b">Em andamento${active.length ? ` <i>${active.length}</i>` : ""}</button><button data-bz="h">Histórico</button></div>
          ${list("a", avail, "Nenhum bônus para resgatar agora. Gire a roleta diária para ganhar apostas e rodadas grátis.", true)}
          ${list("b", active, "Nenhum bônus com rollover em andamento.")}
          ${list("h", hist, "Seu histórico de bônus aparece aqui.")}
          <div class="ap-card"><h3>Indique um amigo</h3>
            <p class="muted small" style="margin-bottom:8px">${ref?.reward ? `Ganhe ${RS.money(ref.reward)} de bônus quando seu amigo depositar ${RS.money(ref.min || 10)} e apostar ${RS.money(ref.min || 10)}.` : "Convide amigos para a Real Sports."}
              ${ref ? ` Convidados: <b>${ref.invited}</b> · com depósito: <b>${ref.qualified}</b> · ganho: <b>${RS.money(ref.earned)}</b>` : ""}</p>
            <input class="input" readonly value="${url}" style="margin-bottom:8px"><button class="btn btn-primary w-full" id="ref-cp">Copiar link</button></div>`;
        RS.$("#cp-f", w).onsubmit = async (e) => {
          e.preventDefault();
          try { RS.toast(await RS.rpc("redeem_coupon", { p_code: e.target.c.value }), "ok"); RS.refreshBalance(); show("bonus"); } catch (err) { RS.toast(err.message, "error"); }
        };
        RS.$("#ref-cp", w).onclick = async () => { try { await navigator.clipboard.writeText(url); RS.toast("Link copiado!", "ok"); } catch { /* sem permissão */ } };
        const close = () => RS.$("[data-x]", w)?.click();
        const playGame = (id) => { close(); if (window.RScasino) window.RScasino.open(id); else location.href = "index.html#casino"; };
        body.onclick = async (e) => {
          const t = e.target;
          const tb = t.closest("[data-bz]");
          if (tb) { RS.$$("[data-bz]", w).forEach((x) => x.classList.toggle("active", x === tb)); RS.$$("[data-bzl]", w).forEach((x) => x.classList.toggle("hidden", x.dataset.bzl !== tb.dataset.bz)); return; }
          if (t.closest("[data-bzw]")) { close(); if (window.RSwheel) window.RSwheel(); else location.href = "index.html"; return; }
          const fu = t.closest("[data-fbuse]");
          if (fu) {
            close();
            if (!window.RSsports) { location.href = "index.html"; return; }
            document.querySelector('[data-tabs] [data-tab="sports"]')?.click();
            window.RSsports.useFreebet(+fu.dataset.fbuse);
            RS.toast("Monte o bilhete e selecione a aposta grátis antes de apostar.", "ok");
            return;
          }
          const go = t.closest("[data-fsgo]");
          if (go) { playGame(go.dataset.fsgo); return; }
          const pk = t.closest("[data-fspick]");
          if (pk) {
            const { data: gs } = await sb.rpc("freespin_games");
            const m = RS.modal(`<h3>Escolha o jogo</h3><p class="muted small" style="margin-bottom:10px">Depois de começar, as rodadas ficam nesse jogo.</p>
              <div class="fs-games">${(gs || []).map((g) => `<button data-fsg="${RS.esc(g.id)}"><img src="${RS.esc(g.image || "")}" alt="" loading="lazy"><span>${RS.esc(g.name)}</span></button>`).join("") || `<p class="muted">Nenhum jogo disponível hoje.</p>`}</div>`);
            m.addEventListener("click", async (ev) => {
              const g = ev.target.closest("[data-fsg]");
              if (!g) return;
              try { await RS.rpc("freespin_pick", { p_reward: +pk.dataset.fspick, p_game: g.dataset.fsg }); m.remove(); playGame(g.dataset.fsg); }
              catch (err) { RS.toast(err.message, "error"); }
            });
            return;
          }
          const b = t.closest("[data-bx]");
          if (!b || !confirm("Cancelar o bônus? O valor do bônus é retirado do saldo e o saque fica liberado.")) return;
          try { await RS.rpc("cancel_my_bonus", { p_id: +b.dataset.bx }); RS.toast("Bônus cancelado.", "ok"); RS.refreshBalance(); show("bonus"); } catch (err) { RS.toast(err.message, "error"); }
        };
      } else body.onclick = null;
      if (k === "kyc") {
        const { data: docs } = await sb.from("kyc_documents").select("*").eq("user_id", p.id).order("created_at", { ascending: false });
        const DOC = { rg: "RG", cnh: "CNH", comprovante: "Comprovante de residência", selfie: "Selfie com documento" };
        const ST = { pendente: "Não enviada", em_analise: "Em análise", aprovado: "Aprovada", rejeitado: "Rejeitada" };
        body.innerHTML = `<div class="ap-card"><h3>Verificação de identidade</h3>
            <p class="small" style="margin-bottom:8px">Status: <span class="badge b-${p.kyc_status || "pendente"}">${ST[p.kyc_status] || ST.pendente}</span></p>
            <p class="muted small" style="margin-bottom:10px">Envie um documento com foto (RG ou CNH) e um comprovante de residência. Fotos nítidas, sem cortes. JPG, PNG ou PDF até 8 MB. Com a verificação aprovada, seus saques são liberados mais rápido.</p>
            <form id="kyc-f">
              <div class="ap-field"><label>Tipo de documento</label><select class="input" name="t">${Object.entries(DOC).map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></div>
              <div class="ap-field"><label>Arquivo</label><input class="input" name="f" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required></div>
              <button class="btn btn-dark w-full">Enviar documento</button></form></div>
          <div class="ap-card ap-list"><h3>Documentos enviados</h3>${docs?.length ? docs.map((d) => `<div class="tx-row"><div><b>${DOC[d.doc_type]}</b><small>${RS.date(d.created_at)}${d.reason ? " · " + RS.esc(d.reason) : ""}</small></div>
            <span class="badge b-${d.status}">${ST[d.status] || d.status}</span></div>`).join("") : `<p class="muted">Nenhum documento enviado.</p>`}</div>`;
        RS.$("#kyc-f", w).onsubmit = async (e) => {
          e.preventDefault();
          const f = new FormData(e.target), file = f.get("f"), btn = e.target.querySelector("button");
          if (!file?.size) return;
          if (file.size > 8 * 1024 * 1024) return RS.toast("Arquivo maior que 8 MB.", "error");
          btn.disabled = true;
          try {
            const path = `${p.id}/${Date.now()}-${f.get("t")}.${(file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "")}`;
            const { error } = await sb.storage.from("kyc").upload(path, file, { contentType: file.type });
            if (error) throw error;
            await RS.rpc("kyc_submit", { p_doc_type: f.get("t"), p_path: path });
            p.kyc_status = "em_analise";
            RS.toast("Documento enviado para análise.", "ok");
            show("kyc");
          } catch (err) { RS.toast(err.message, "error"); btn.disabled = false; }
        };
      }
      if (k === "data") {
        const { data: pix } = await sb.rpc("my_last_pix_key");
        const cpfMask = (c) => c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
        const KYC = { aprovado: "Verificada", em_analise: "Em análise", recusado: "Recusada", pendente: "Não verificada" };
        const KT = { cpf: "CPF", cnpj: "CNPJ", email: "E-mail", telefone: "Celular", aleatoria: "Chave aleatória" };
        const f = (l, v) => `<div class="ap-field"><label>${l}</label><input class="input" readonly value="${RS.esc(v)}"></div>`;
        body.innerHTML = `<div class="ap-card"><h3>Informações gerais</h3>
            ${f("ID", p.id)}${p.full_name ? f("Nome completo", p.full_name) : ""}${f("Nome de usuário", p.username || "")}${f("E-mail", p.email || "")}
            ${f("Membro desde", new Date(p.created_at).toLocaleDateString("pt-BR"))}
            <p class="muted small">Para corrigir nome ou e-mail, fale com o suporte.</p></div>
          <div class="ap-card"><h3>Documento</h3>
            ${p.cpf ? f("CPF", cpfMask(p.cpf)) : `<div class="ap-field"><label>CPF</label><input class="input" id="dp-cpf" inputmode="numeric" maxlength="14" placeholder="000.000.000-00"></div>
              <button class="btn btn-dark w-full" id="dp-cpf-save">Salvar CPF</button>`}
            <p class="muted small" style="margin-top:8px">O CPF precisa ser o mesmo da conta bancária do saque. Depois de salvo, só o suporte corrige.</p>
            <div class="ap-field" style="margin-top:12px"><label>Verificação da conta</label>
              <div><span class="badge b-${p.kyc_status || "pendente"}">${KYC[p.kyc_status] || KYC.pendente}</span> <button class="btn btn-outline sm" data-t="kyc">Ver verificação</button></div></div></div>
          <div class="ap-card"><h3>Chave PIX para saque</h3>
            ${pix?.key ? f(KT[pix.type] || "Chave", pix.key) : `<p class="muted small">Nenhuma chave ainda. Ela fica salva no seu primeiro saque.</p>`}
            <p class="muted small" style="margin-top:6px">Para trocar, informe outra chave no próximo saque.</p>
            <button class="btn btn-outline sm" data-ap="withdraw" style="margin-top:10px">Sacar</button></div>
          <button class="btn btn-outline sm" data-ap="pass">${RS.icon("key")} Trocar senha</button>`;
        const inp = RS.$("#dp-cpf", body);
        if (inp) {
          inp.oninput = () => (inp.value = cpfMask(inp.value.replace(/\D/g, "").slice(0, 11)));
          RS.$("#dp-cpf-save", body).onclick = async () => {
            try { await RS.rpc("set_my_cpf", { p_cpf: inp.value }); RS.toast("CPF salvo.", "ok"); show("data"); }
            catch (err) { RS.toast(err.message, "error"); }
          };
        }
      }
    }
    w.addEventListener("click", (e) => {
      if (e.target === w || e.target.closest("[data-x]")) { w.remove(); return; }
      const t = e.target.closest("[data-t]");
      if (e.target.closest("[data-side]")) { RS.$(".ap-box", w).classList.toggle("side-open"); return; }
      if (e.target.closest(".ap-main") && !e.target.closest(".ap-side")) RS.$(".ap-box", w).classList.remove("side-open");
      if (t) { RS.$(".ap-box", w).classList.remove("side-open"); show(t.dataset.t); return; }
      const a = e.target.closest("[data-ap]")?.dataset.ap;
      if (a === "refresh") { RS.refreshBalance(); show("overview"); }
      if (a === "deposit" || a === "withdraw") moneyModal(a);
      if (a === "pass") resetPass();
      if (a === "logout-all" && confirm("Sair da conta em todos os aparelhos?")) logout("global");
      if (a === "bets" || a === "wheel") { w.remove(); if (a === "wheel") { if (window.RSwheel) window.RSwheel(); else location.href = "index.html"; } else document.querySelector('[data-tabs] [data-tab="history"]')?.click(); }
      if (a === "logout") logout();
      if (a === "export") exportData();
      if (a === "delete") RS.support();
      const cp = e.target.closest("[data-copy]")?.dataset.copy;
      if (cp) navigator.clipboard?.writeText(cp).then(() => RS.toast("ID copiado!", "ok"));
      if (a?.startsWith("pix:")) { const [, id, v] = a.split(":"); showPix(+id, +v); }
    });
    document.addEventListener("rs:balance", () => { if (document.body.contains(w)) show(cur); });
    show(tab);
  }

  // LGPD: cópia dos dados da conta em JSON
  async function exportData() {
    const p = await RS.profile();
    const [tx, bets, lim] = await Promise.all([
      sb.from("transactions").select("*").eq("user_id", p.id),
      sb.from("bets").select("*, bet_selections(*)").eq("user_id", p.id),
      sb.from("user_limits").select("*").eq("user_id", p.id)]);
    const blob = new Blob([JSON.stringify({ perfil: p, transacoes: tx.data, apostas: bets.data, limites: lim.data }, null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "meus-dados-realsports.json" });
    a.click(); URL.revokeObjectURL(a.href);
  }

  // ---------- depósito e saque ----------
  const brl = (n) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  function applyLimits(m, kind, el, long) {
    sb.rpc("money_limits").then(({ data }) => {
      if (!data) return;
      const mn = data[kind + "_min"], mx = data[kind + "_max"], inp = RS.$("#mm-amount", m);
      el.textContent = long === "range" ? `${brl(mn)} - ${mx > 0 ? brl(mx) : "sem limite"}` : long ? `Mínimo ${brl(mn)}${mx > 0 ? `, máximo ${brl(mx)}` : ""}.` : `Mín. ${brl(mn)}${mx > 0 ? ` · Máx. ${brl(mx)}` : ""}`;
      inp.min = mn;
      if (mx > 0) inp.max = mx;
    });
  }
  const PIX_LOGO = `<span class="pay-pix"><svg viewBox="0 0 40 40" aria-hidden="true"><g fill="#32bcad"><rect x="14" y="2" width="12" height="12" rx="3" transform="rotate(45 20 8)"/><rect x="14" y="26" width="12" height="12" rx="3" transform="rotate(45 20 32)"/><rect x="2" y="14" width="12" height="12" rx="3" transform="rotate(45 8 20)"/><rect x="26" y="14" width="12" height="12" rx="3" transform="rotate(45 32 20)"/></g></svg><b>pix</b></span>`;
  const payHead = (t) => `<div class="pay-top"><b>${t}</b></div>
    <div class="pay-bal">${RS.icon("refresh")}<b id="pay-balance">${RS.money(me?.balance || 0)}</b><small>Saldo</small></div>
    <div class="pay-sub"><button class="pay-back" data-pay-close aria-label="Voltar">‹</button><b>Pix</b></div>`;
  const payMethod = (time) => `<div class="pay-card pay-method">${PIX_LOGO}
    <div class="pay-meta"><span>${RS.icon("clock")} ${time}</span><span>⇅ <b class="mm-lim">…</b></span></div></div>`;
  const payAmount = (chips) => `<label class="pay-amt"><i>R$</i><input id="mm-amount" type="number" inputmode="decimal" step="0.01" placeholder="0"></label>
    <div class="pay-chips">${chips.map((v) => `<button class="chip" data-v="${v}">R$${v}</button>`).join("")}</div>`;
  function payWire(m, go) {
    m.classList.add("pay-modal");
    const inp = RS.$("#mm-amount", m), sync = () => { go.classList.toggle("off", !(Number(inp.value) > 0)); inp.style.width = Math.max(1, inp.value.length) + 0.6 + "ch"; };
    RS.$$(".pay-chips .chip", m).forEach((c) => (c.onclick = () => { inp.value = c.dataset.v; sync(); }));
    inp.oninput = sync; sync();
    RS.$("[data-pay-close]", m).onclick = () => m.remove();
  }
  function moneyModal(kind) {
    const dep = kind === "deposit";
    if (!dep) return withdrawModal();
    const m = RS.modal(`${payHead("Depósito")}${payMethod("Imediato")}
      <div class="pay-card">${payAmount([50, 200, 500])}
        <div class="pay-row">${RS.icon("id")}<span><b>Pague de uma conta no seu CPF</b><small>Qualquer banco. O saldo entra assim que o Pix for confirmado.</small></span></div>
        <button class="btn btn-green w-full pay-go" id="mm-go">Depósito</button></div>
      <p class="pay-foot">${RS.icon("lock")} Pagamento seguro via Pix</p>`);
    applyLimits(m, "dep", RS.$(".mm-lim", m), "range");
    payWire(m, RS.$("#mm-go", m));
    if (!dep) sb.rpc("my_last_pix_key").then(({ data }) => {
      if (data?.key && !RS.$("#mm-key", m).value) { RS.$("#mm-key", m).value = data.key; RS.$("#mm-ktype", m).value = data.type; }
    });
    if (dep) warmPix();
    RS.$("#mm-go", m).onclick = async (e) => {
      const btn = e.currentTarget, v = Number(RS.$("#mm-amount", m).value);
      if (!(v > 0)) return RS.toast("Digite o valor do depósito.", "error");
      btn.disabled = true;
      try {
        const id = await RS.rpc(dep ? "request_deposit" : "request_withdraw", dep ? { p_amount: v }
          : { p_amount: v, p_pix_key: RS.$("#mm-key", m).value, p_pix_type: RS.$("#mm-ktype", m).value });
        m.remove();
        if (dep) await showPix(id, v);
        else RS.toast(`Saque #${id} solicitado. O PIX cai na chave informada após a aprovação.`, "ok");
        RS.refreshBalance();
      } catch (err) { RS.toast(err.message, "error"); btn.disabled = false; }
    };
  }

  // Saque PIX: CPF do titular (cadastrado uma vez), valor e chave PIX
  async function withdrawModal() {
    const p = await RS.profile();
    if (!p) { location.href = "login.html"; return; }
    const cpfMask = (c) => c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    const m = RS.modal(`${payHead("Saque")}${payMethod("Até 1 hora")}
      <div class="pay-card">${payAmount([50, 100, 500])}
        <label class="wd-l">CPF do titular</label>
        <input class="input" id="wd-cpf" inputmode="numeric" maxlength="14" placeholder="000.000.000-00" ${p.cpf ? `readonly value="${cpfMask(p.cpf)}"` : ""}>
        <label class="wd-l">Chave Pix</label>
        <div class="wd-key"><select class="input" id="mm-ktype"><option value="cpf">CPF</option><option value="email">E-mail</option><option value="telefone">Celular</option>
          <option value="aleatoria">Chave aleatória</option></select>
          <input class="input" id="mm-key" maxlength="77" placeholder="Sua chave Pix" autocomplete="off"></div>
        <p class="pay-note"><b>Importante:</b> a conta bancária precisa estar no CPF cadastrado na Real Sports, senão o Pix não é processado.${p.cpf ? " Para corrigir o CPF, fale com o suporte." : " Depois de salvo, o CPF só pode ser corrigido pelo suporte."}</p>
        <button class="btn btn-dark w-full pay-go" id="mm-go">Saque</button></div>
      <p class="pay-foot">${RS.icon("clock")} Normalmente cai em poucos minutos após a aprovação</p>`);
    const type = RS.$("#mm-ktype", m), key = RS.$("#mm-key", m), cpf = RS.$("#wd-cpf", m);
    const syncKey = () => { if (type.value === "cpf") { key.value = cpf.value; key.readOnly = true; } else key.readOnly = false; };
    type.onchange = () => { key.value = ""; syncKey(); };
    cpf.oninput = () => { cpf.value = cpfMask(cpf.value.replace(/\D/g, "").slice(0, 11)); syncKey(); };
    syncKey();
    applyLimits(m, "wd", RS.$(".mm-lim", m), "range");
    payWire(m, RS.$("#mm-go", m));
    sb.rpc("my_last_pix_key").then(({ data }) => {
      if (data?.key && data.type !== "cpf" && data.type !== "cnpj") { type.value = data.type; key.readOnly = false; key.value = data.key; }
    });
    RS.$("#mm-go", m).onclick = async (e) => {
      const btn = e.currentTarget, v = Number(RS.$("#mm-amount", m).value);
      btn.disabled = true;
      try {
        if (!p.cpf) { p.cpf = await RS.rpc("set_my_cpf", { p_cpf: cpf.value }); cpf.readOnly = true; }
        const id = await RS.rpc("request_withdraw", { p_amount: v, p_pix_key: key.value, p_pix_type: type.value });
        m.remove();
        RS.toast(`Saque #${id} solicitado. O PIX cai na chave informada após a aprovação.`, "ok");
        RS.refreshBalance();
      } catch (err) { RS.toast(err.message, "error"); btn.disabled = false; }
    };
  }

  // Gera o PIX no servidor (função pix-create) e mostra QR + copia e cola
  // Acorda a função pix-create (cold start) enquanto o jogador escolhe o valor
  let pixWarm = 0;
  function warmPix() {
    if (Date.now() - pixWarm < 60_000) return;
    pixWarm = Date.now();
    fetch(`${SUPABASE_URL}/functions/v1/pix-create`, { method: "OPTIONS" }).catch(() => {});
  }

  async function showPix(id, v) {
    const w = RS.modal(`${payHead("Depósito")}<div class="pay-card"><div class="pay-val"><small>Valor do depósito</small><b>${RS.money(v)}</b></div>
      <div class="pix-wait"><span class="pix-spin"></span>Gerando QR code…</div></div>`);
    w.classList.add("pay-modal");
    RS.$("[data-pay-close]", w).onclick = () => w.remove();
    const { data, error } = await sb.functions.invoke("pix-create", { body: { tx_id: id } });
    if (error || data?.error) {
      w.remove();
      RS.toast(`Depósito #${id} criado, mas o PIX não foi gerado: ${data?.error || "provedor indisponível"}`, "error");
      return;
    }
    if (!document.body.contains(w)) return;
    RS.$(".rs-modal-box", w).innerHTML = `<button class="rs-modal-x" aria-label="Fechar">×</button>${payHead("Depósito")}
      <div class="pay-card"><div class="pay-val"><small>Valor do depósito</small><b>${RS.money(v)}</b><em id="pix-exp"></em></div>
        <ol class="pay-steps"><li>Abra o app do seu banco e escolha <b>Pix</b></li><li>Escaneie o QR code ou use o <b>Pix Copia e Cola</b></li><li>Confirme o pagamento. O saldo entra sozinho</li></ol>
        ${data.qr_base64 ? `<img class="pay-qr" src="data:image/png;base64,${data.qr_base64}" alt="QR code PIX">` : ""}
        <label class="wd-l">Pix Copia e Cola</label>
        <div class="pay-code"><input class="input" id="pix-code" readonly value="${RS.esc(data.qr_code || "")}"><button class="btn btn-green" id="pix-copy">${RS.icon("copy")} Copiar</button></div>
        <div class="pay-wait"><span class="pix-spin"></span>Aguardando pagamento…</div></div>`;
    RS.$("[data-pay-close]", w).onclick = () => w.remove();
    RS.$("#pix-copy", w).onclick = async () => {
      try { await navigator.clipboard.writeText(data.qr_code); } catch { RS.$("#pix-code", w).select(); document.execCommand("copy"); }
      RS.toast("Código copiado!", "ok");
    };
    const end = data.expires_at ? new Date(data.expires_at).getTime() : 0;
    const tick = () => {
      if (!document.body.contains(w)) return clearInterval(timer);
      const s = Math.max(0, Math.round((end - Date.now()) / 1000));
      RS.$("#pix-exp", w).textContent = s ? `Expira em ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "PIX expirado. Gere um novo depósito.";
      if (!s) clearInterval(timer);
    };
    const timer = end ? setInterval(tick, 1000) : 0;
    if (end) tick();
    // o aviso em tempo real se perde quando o celular sai para o app do banco: confere também ao voltar e a cada 4 s
    let paid = false;
    const stop = () => {
      clearInterval(poll); document.removeEventListener("rs:tx", onTx);
      document.removeEventListener("visibilitychange", check); removeEventListener("focus", check); removeEventListener("pageshow", check);
    };
    const done = () => {
      if (paid) return;
      paid = true; stop(); clearInterval(timer); RS.refreshBalance();
      if (!document.body.contains(w)) return RS.toast(`Depósito de ${RS.money(v)} confirmado!`, "ok");
      RS.$(".rs-modal-box", w).innerHTML = `${payHead("Depósito")}<div class="pay-card pay-ok">
        <span class="pay-ok-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
        <b>Pagamento confirmado!</b><p><strong>${RS.money(v)}</strong> já está no seu saldo.</p>
        <button class="btn btn-green w-full pay-go" data-pay-close>Começar a apostar</button></div>`;
      RS.$$("[data-pay-close]", w).forEach((x) => (x.onclick = () => w.remove()));
      setTimeout(() => w.remove(), 6000);
    };
    const check = async () => {
      if (paid || document.visibilityState === "hidden") return;
      if (!document.body.contains(w)) return stop();
      const { data: t } = await sb.from("transactions").select("status").eq("id", id).maybeSingle();
      if (t?.status === "done") done();
    };
    const onTx = (e) => { if (String(e.detail.id) === String(id) && e.detail.status === "done") done(); };
    const poll = setInterval(check, 4000);
    document.addEventListener("rs:tx", onTx);
    document.addEventListener("visibilitychange", check); addEventListener("focus", check); addEventListener("pageshow", check);
  }

  document.addEventListener("rs:balance", async () => {
    const p = await RS.profile();
    if (!p) return;
    me = p;
    for (const id of ["hdr-balance", "pop-balance", "la-bal", "pay-balance"]) {
      const b = document.getElementById(id);
      if (b) { b.textContent = RS.money(p.balance); b.classList.add("flash"); setTimeout(() => b.classList.remove("flash"), 600); }
    }
  });
  // banners e outros atalhos pedem o depósito por evento
  document.addEventListener("rs:deposit", () => (me ? panel("overview") : (location.href = "login.html?cadastro")));
  document.addEventListener("rs:bonus", () => (me ? panel("bonus") : (location.href = "login.html")));
  // avisos do próprio usuário: canal privado user:<id> (Broadcast disparado por trigger, migration 089)
  let userCh = null;
  function listen() {
    const uid = me?.id || null;
    if (userCh?.uid === uid) return;
    if (userCh) sb.removeChannel(userCh);
    userCh = null;
    if (!uid) return;
    userCh = sb.channel("user:" + uid, { config: { private: true } })
      .on("broadcast", { event: "notif" }, ({ payload }) => { if (payload.popup) popups(); else RS.toast("🔔 " + payload.title, "info"); bell(); })
      .on("broadcast", { event: "tx" }, ({ payload }) => document.dispatchEvent(new CustomEvent("rs:tx", { detail: payload })))
      .subscribe();
    userCh.uid = uid;
  }
  sb.auth.onAuthStateChange((ev) => {
    if (ev === "SIGNED_IN") sessionStorage.removeItem("rs-login-logged"); if (ev === "SIGNED_IN" || ev === "SIGNED_OUT") render();
  });
  render();
})();
