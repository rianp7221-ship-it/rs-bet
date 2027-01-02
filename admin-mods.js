// =====================================================
//  admin-mods.js — módulos Usuários, Financeiro e Apostas do painel
// =====================================================
(() => {
  const esc = RS.esc, M = RS.money;
  const betBadge = (b) => (b.status === "cashout" ? RS.betBadge(b) : A().badge(b.status));
  const A = () => window.RSadmin;
  const main = () => RS.$("#adm-main");

  // ---------- USUÁRIOS (CRM) ----------
  const RISK = { baixo: "Baixo", medio: "Médio", alto: "Alto" };
  async function users(openId) {
    if (openId) return profile(openId);
    const { can, act, table, head } = A();
    main().innerHTML = head("Usuários", can("users.message") ? `<button class="btn btn-outline" id="u-msg-all">Mensagem para todos</button>` : "") + `
      <div class="filters panel">
        <input class="input" id="u-q" placeholder="Nome, e-mail, ID ou IP" style="min-width:220px">
        <select class="input" id="u-st"><option value="">Todos</option><option value="ativo">Ativos</option><option value="bloqueado">Bloqueados</option><option value="equipe">Equipe</option></select>
        <select class="input" id="u-risk"><option value="">Qualquer risco</option><option value="baixo">Risco baixo</option><option value="medio">Risco médio</option><option value="alto">Risco alto</option></select>
        <select class="input" id="u-ord"><option value="nome">Nome (A–Z)</option><option value="">Mais recentes</option><option value="saldo">Maior saldo</option></select>
        <input class="input" id="u-min" type="number" placeholder="Saldo mín." style="width:110px">
        <input class="input" id="u-max" type="number" placeholder="Saldo máx." style="width:110px">
        <input class="input" id="u-country" placeholder="País (BR)" maxlength="2" style="width:90px">
        <label class="small" style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="u-ip"> Só contas com IP igual a outra</label>
      </div>
      <div id="u-pending"></div><div id="u-list"></div>`;
    const PAGE = 200;
    let shown = [], seq = 0;
    async function load(more) {
      const val = (id) => RS.$(id).value.trim(), my = ++seq;
      if (!more) shown = [];
      const r = await RS.rpc("admin_search_users", { p_q: val("#u-q") || null, p_status: val("#u-st") || null, p_risk: val("#u-risk") || null,
        p_min_balance: val("#u-min") ? Number(val("#u-min")) : null, p_max_balance: val("#u-max") ? Number(val("#u-max")) : null,
        p_country: val("#u-country") || null, p_order: val("#u-ord") || null, p_same_ip: RS.$("#u-ip").checked, p_limit: PAGE, p_offset: shown.length }).catch((e) => { RS.toast(e.message, "error"); return { rows: [], total: 0 }; });
      if (my !== seq) return;
      shown = shown.concat(r.rows);
      RS.$("#u-list").innerHTML = `<p class="muted small" style="margin-bottom:6px">${shown.length < r.total ? `${shown.length} de ` : ""}${r.total} usuário(s)</p>` + table(
        ["Usuário", "Saldo", "Depósitos", "Bilhetes", "Risco", "País", "Último acesso", ""], shown.map((u) => [
          `<a href="#" data-open-user="${u.id}" style="color:var(--primary)"><b>${esc(u.full_name || u.email)}</b></a>${u.full_name ? `<br><small>${esc(u.email)}</small>` : ""}
           ${u.staff_role ? `<span class="badge b-won">${u.staff_role}</span>` : ""}${u.blocked ? ' <span class="badge b-lost">bloqueado</span>' : ""}${u.excluded ? ' <span class="badge b-pending">em pausa</span>' : ""}${u.referral_banned ? ' <span class="badge b-lost">fora da indicação</span>' : ""}`,
          M(u.balance), M(u.deposits), u.bets_count, `<span class="badge ${u.risk_level === "alto" ? "sev-critica" : u.risk_level === "medio" ? "sev-alta" : ""}">${RISK[u.risk_level]}</span>`,
          esc(u.country), (u.last_login_at ? RS.date(u.last_login_at) : "-") + (u.last_ip ? `<br><a href="#" data-ip="${esc(u.last_ip)}" class="small" style="color:var(--primary)">${esc(u.last_ip)}</a>` : "")
            + (u.same_ip ? `<br><span class="badge sev-alta">IP igual a ${u.same_ip} conta(s)</span>`
              + (u.same_ip_users || []).map((o) => `<br><a href="#" data-open-user="${o.id}" class="small" style="color:var(--primary)">${esc(o.full_name || o.email)}</a>${o.full_name ? ` <small class="muted">${esc(o.email)}</small>` : ""}`).join("") : ""),
          `<button class="btn sm" data-open-user="${u.id}">Abrir</button>`]), "Nenhum usuário encontrado.")
        + (shown.length < r.total ? `<button class="btn btn-outline w-full" id="u-more" style="margin-top:10px">Carregar mais (${r.total - shown.length})</button>` : "");
      RS.$("#u-more")?.addEventListener("click", (e) => { e.target.disabled = true; load(true); });
      if (more) return;
      if (can("users.balance")) {
        const { data: pa } = await sb.from("pending_actions").select("*").eq("status", "pendente").order("created_at");
        RS.$("#u-pending").innerHTML = pa?.length ? `<div class="panel"><h2>Ajustes aguardando 2º aprovador</h2>${table(["Pedido", "Quem pediu", "Detalhes", ""], pa.map((a) => [
          `#${a.id} · ${RS.date(a.created_at)}`, esc(a.requested_email || ""), `${M(a.payload.amount)} · ${esc(a.payload.reason)} · <a href="#" data-open-user="${a.payload.user_id}" style="color:var(--primary)">jogador</a>`,
          `<button class="btn sm" data-pa="${a.id}" data-ok="1">Aprovar</button><button class="btn sm danger" data-pa="${a.id}">Recusar</button>`]))}</div>` : "";
      }
    }
    let t;
    ["#u-q", "#u-min", "#u-max", "#u-country"].forEach((id) => (RS.$(id).oninput = () => { clearTimeout(t); t = setTimeout(() => load(), 350); }));
    ["#u-st", "#u-risk", "#u-ord", "#u-ip"].forEach((id) => (RS.$(id).onchange = () => load()));
    RS.$("#u-list").addEventListener("click", (e) => {
      const ip = e.target.closest("[data-ip]")?.dataset.ip;
      if (!ip) return;
      e.preventDefault(); RS.$("#u-q").value = ip; RS.$("#u-ip").checked = false; load();
    });
    RS.$("#u-pending").onclick = async (e) => {
      const b = e.target.closest("[data-pa]");
      if (b && await act("admin_decide_action", { p_id: +b.dataset.pa, p_approve: !!b.dataset.ok, p_reason: null }, b.dataset.ok ? "Ajuste aprovado" : "Pedido recusado")) load();
    };
    RS.$("#u-msg-all")?.addEventListener("click", () => sendMessage(null));
    await load();
  }

  async function sendMessage(userId) {
    const v = await A().ask(userId ? "Enviar mensagem" : "Mensagem para todos os jogadores", [
      { name: "title", label: "Título", required: true }, { name: "body", label: "Mensagem", type: "textarea" },
      { name: "popup", label: "Onde aparece", value: "0", options: [["0", "Só no sino"], ["1", "Na tela do cliente (abre sozinho até ele tocar em Entendi)"]] }], "Enviar");
    if (v) { const n = await A().act("admin_send_notification", { p_user: userId, p_title: v.title, p_body: v.body, p_popup: v.popup === "1" }); if (n) RS.toast(`Enviada para ${n} jogador(es)`, "ok"); }
  }

  async function profile(id) {
    const { can, act, ask, table, head, badge } = A();
    const d = await RS.rpc("admin_user_profile", { p_user: id });
    const p = d.profile, t = d.totals, l = d.limits || {};
    main().innerHTML = head(`${esc(p.full_name || p.email)}`, `<button class="btn btn-outline" data-back>← Voltar</button>`) + `
      <div class="panel"><p><b>${esc(p.email)}</b> · ID <code>${p.id}</code>${p.phone ? ` · <a href="https://wa.me/${p.phone}" target="_blank" rel="noopener" style="color:var(--primary)">WhatsApp (${p.phone.slice(2, 4)}) ${p.phone.slice(4, 9)}-${p.phone.slice(9)}</a>` : ""}</p>
        <p style="margin-top:6px">${p.blocked ? '<span class="badge b-lost">bloqueado</span> ' : '<span class="badge b-won">ativo</span> '}
          <span class="badge ${p.risk_level === "alto" ? "sev-critica" : p.risk_level === "medio" ? "sev-alta" : ""}">risco ${RISK[p.risk_level]}</span>
          ${l.self_excluded_until && new Date(l.self_excluded_until) > new Date() ? `<span class="badge b-pending">em pausa até ${RS.date(l.self_excluded_until)}</span>` : ""}
          ${d.alerts ? `<span class="badge sev-critica">${d.alerts} alerta(s) aberto(s)</span>` : ""}
          ${p.referral_banned ? '<span class="badge b-lost">fora do Indique e ganhe</span>' : ""}
          · País ${esc(p.country)} · Cadastro ${RS.date(p.created_at)} · Último acesso ${p.last_login_at ? RS.date(p.last_login_at) + " (" + esc(p.last_ip || "") + ")" : "-"}</p>
        <div class="filters" id="pf-acts" style="margin:12px 0 0">
          ${can("users.balance") ? `<button class="btn sm" data-a="adj">Ajustar saldo</button>` : ""}
          ${can("users.block") ? `<button class="btn sm ${p.blocked ? "" : "danger"}" data-a="blk">${p.blocked ? "Desbloquear" : "Bloquear"}</button><button class="btn sm" data-a="risk">Nível de risco</button><button class="btn sm" data-a="ref">${p.referral_banned ? "Voltar ao Indique e ganhe" : "Tirar do Indique e ganhe"}</button>${p.username === "Conta excluída" ? "" : `<button class="btn sm danger" data-a="del">Excluir conta</button>`}` : ""}
          ${can("users.message") ? `<button class="btn sm" data-a="msg">Enviar mensagem</button>` : ""}
          ${can("users.limits") ? `<button class="btn sm" data-a="lim">Limites de jogo</button>` : ""}
          <button class="btn sm" data-a="note">Adicionar nota</button></div></div>
      <div class="kpis">${[["Saldo", M(p.balance)], ["Depósitos", M(t.deposits)], ["Saques", M(t.withdrawals)], ["Apostado", M(t.staked)], ["Prêmios", M(t.won)],
        ["Resultado p/ casa", M(t.staked - t.won), t.staked - t.won >= 0], ["Ajustes manuais", M(t.adjust)], ["Método mais usado", t.method]]
        .map(([k, v, ok]) => `<div class="kpi ${ok === true ? "pos" : ok === false ? "neg" : ""}"><small>${k}</small><b>${v}</b></div>`).join("")}</div>
      <div class="tabs-sm" id="pf-tabs">${[["bets", "Apostas"], ["casino", "Cassino"], ["tx", "Transações"], ["dev", "Logins e dispositivos"], ["linked", `Contas ligadas (${d.linked.length})`],
        ["notes", `Notas (${d.notes.length})`], ["limits", "Limites"]].map(([k, v], i) => `<button class="chip ${i ? "" : "active"}" data-t="${k}">${v}</button>`).join("")}</div>
      <div id="pf-body"></div>`;
    async function tab(k) {
      RS.$$("#pf-tabs .chip").forEach((x) => x.classList.toggle("active", x.dataset.t === k));
      const box = RS.$("#pf-body");
      if (k === "bets") {
        const { data } = await sb.from("bets").select("*, bet_selections(pick, odd, status, matches(home, away))").eq("user_id", id).order("created_at", { ascending: false }).limit(1000);
        box.innerHTML = table(["#", "Data", "Seleções", "Aposta", "Odd", "Retorno", "Status"], (data || []).map((b) => [b.id, RS.date(b.created_at),
          b.bet_selections.map((s) => `${esc(s.matches?.home)} x ${esc(s.matches?.away)} · ${s.pick} @ ${s.odd} ${badge(s.status)}`).join("<br>"),
          M(b.stake), b.total_odd, M(b.status === "cashout" ? b.cashout_amount : b.potential), betBadge(b)]), "Sem apostas.");
      }
      if (k === "casino") {
        const { data } = await sb.from("casino_games").select("id,game,stake,mines,multiplier,payout,status,created_at").eq("user_id", id).order("created_at", { ascending: false }).limit(100);
        box.innerHTML = table(["#", "Data", "Jogo", "Aposta", "Mult.", "Prêmio", "Status"], (data || []).map((g) => [g.id, RS.date(g.created_at),
          g.game === "mines" ? `Mines (${g.mines})` : g.game === "leao" ? "Leão da Sorte" : "Dados", M(g.stake), Number(g.multiplier).toFixed(2) + "x", M(g.payout), badge(g.status)]), "Sem partidas.");
      }
      if (k === "tx") {
        const { data } = await sb.from("transactions").select("*").eq("user_id", id).order("created_at", { ascending: false }).limit(200);
        box.innerHTML = table(["#", "Data", "Descrição", "Valor", "Status"], (data || []).map((x) => [x.id, RS.date(x.created_at), esc(x.description || x.type),
          `<span class="${x.amount >= 0 ? "pos" : "neg"}">${M(x.amount)}</span>`, badge(x.status)]), "Sem transações.");
      }
      if (k === "dev") box.innerHTML = table(["Data", "IP", "Dispositivo (hash)", "Navegador"], d.devices.map((x) => [RS.date(x.created_at), esc(x.ip || ""),
        `<code>${esc((x.fingerprint || "").slice(0, 12))}</code>`, `<small>${esc(x.user_agent || "")}</small>`]), "Nenhum login registrado ainda.");
      if (k === "linked") box.innerHTML = table(["Conta", "Status"], d.linked.map((x) => [`<a href="#" data-open-user="${x.id}" style="color:var(--primary)">${esc(x.email)}</a>`,
        x.blocked ? badge("lost", "bloqueado") : badge("won", "ativo")]), "Nenhuma conta usa o mesmo dispositivo ou IP.");
      if (k === "notes") box.innerHTML = table(["Data", "Autor", "Nota"], d.notes.map((n) => [RS.date(n.created_at), esc(n.author_email || ""), esc(n.body)]), "Sem notas.");
      if (k === "limits") box.innerHTML = table(["Limite", "Valor"], [["Depósito/dia", l.deposit_day ? M(l.deposit_day) : "-"], ["Depósito/semana", l.deposit_week ? M(l.deposit_week) : "-"],
        ["Depósito/mês", l.deposit_month ? M(l.deposit_month) : "-"], ["Perda/dia", l.loss_day ? M(l.loss_day) : "-"],
        ["Pausa até", l.self_excluded_until ? RS.date(l.self_excluded_until) : "-"], ["Mudança agendada", l.pending ? `${esc(JSON.stringify(l.pending))} em ${RS.date(l.pending_at)}` : "-"]]);
    }
    RS.$("#pf-tabs").onclick = (e) => { const b = e.target.closest("[data-t]"); if (b) tab(b.dataset.t); };
    main().querySelector("[data-back]").onclick = () => A().go("users");
    RS.$("#pf-acts").onclick = async (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (!a) return;
      let ok = null;
      if (a === "adj") {
        const v = await ask("Ajustar saldo", [{ name: "amount", label: "Valor (negativo para retirar)", type: "number", required: true },
          { name: "reason", label: "Motivo (fica na auditoria)", type: "textarea", required: true }]);
        if (v) { ok = await act("admin_adjust_balance", { p_user: id, p_amount: Number(v.amount), p_reason: v.reason }); if (ok) RS.toast(ok === "pendente" ? "Pedido criado: outra pessoa precisa aprovar." : "Saldo ajustado", "ok"); }
      }
      if (a === "blk") {
        const v = p.blocked ? { reason: null } : await ask("Bloquear conta", [{ name: "reason", label: "Motivo do bloqueio", type: "textarea", required: true }]);
        if (v) ok = await act("admin_set_blocked", { p_user: id, p_blocked: !p.blocked, p_reason: v.reason }, "Atualizado");
      }
      if (a === "ref") {
        const v = p.referral_banned ? { reason: null } : await ask("Tirar do Indique e ganhe", [{ name: "reason", label: "Motivo (fica na auditoria). Ele não ganha mais bônus de indicação nem entra no ranking.", type: "textarea", required: true }]);
        if (v) ok = await act("admin_set_referral_ban", { p_user: id, p_ban: !p.referral_banned, p_reason: v.reason }, "Atualizado");
      }
      if (a === "del") {
        const v = await ask("Excluir conta", [{ name: "reason", label: "Motivo (fica na auditoria). O login, nome, e-mail e CPF são apagados; bilhetes e transações continuam no financeiro.", type: "textarea", required: true }]);
        if (v && confirm("Excluir esta conta? Não dá para desfazer.")) ok = await act("admin_delete_account", { p_user: id, p_reason: v.reason }, "Conta excluída");
      }
      if (a === "risk") {
        const v = await ask("Nível de risco", [{ name: "level", label: "Nível", value: p.risk_level, options: Object.entries(RISK) }, { name: "reason", label: "Motivo", type: "textarea", required: true }]);
        if (v) ok = await act("admin_set_risk", { p_user: id, p_level: v.level, p_reason: v.reason }, "Risco atualizado");
      }
      if (a === "msg") return sendMessage(id);
      if (a === "lim") {
        const v = await ask("Limites de jogo responsável", [
          { name: "dd", label: "Depósito/dia (R$, vazio = sem limite)", type: "number", value: l.deposit_day ?? "" },
          { name: "dw", label: "Depósito/semana", type: "number", value: l.deposit_week ?? "" },
          { name: "dm", label: "Depósito/mês", type: "number", value: l.deposit_month ?? "" },
          { name: "ld", label: "Perda/dia", type: "number", value: l.loss_day ?? "" },
          { name: "ex", label: "Pausa até (vazio = sem pausa)", type: "datetime-local", value: l.self_excluded_until ? new Date(new Date(l.self_excluded_until) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "" },
          { name: "reason", label: "Motivo", type: "textarea", required: true }]);
        const n = (x) => (x === "" ? null : Number(x));
        if (v) ok = await act("admin_set_limits", { p_user: id, p_deposit_day: n(v.dd), p_deposit_week: n(v.dw), p_deposit_month: n(v.dm), p_loss_day: n(v.ld),
          p_excluded_until: v.ex ? new Date(v.ex).toISOString() : null, p_reason: v.reason }, "Limites salvos");
      }
      if (a === "note") {
        const v = await ask("Nota interna", [{ name: "body", label: "Nota (só a equipe vê)", type: "textarea", required: true }]);
        if (v) ok = await act("admin_add_note", { p_user: id, p_body: v.body }, "Nota salva");
      }
      if (ok) profile(id);
    };
    await tab("bets");
  }

  // ---------- FINANCEIRO ----------
  const LEVEL = { rapido: ["Rápido", "b-won"], manual: ["Manual", "b-pending"], dupla: ["2 aprovadores", "b-lost"] };
  async function finance() {
    const { can, act, ask, table, head, badge, csv } = A();
    main().innerHTML = head("Financeiro") + `
      <div class="tabs-sm" id="f-tabs"><button class="chip active" data-v="queue">Fila de saques</button><button class="chip" data-v="all">Depósitos e saques</button><button class="chip" data-v="rec">Reconciliação</button><button class="chip" data-v="auto">Automação</button></div>
      <div id="f-body"></div>`;
    let view = "queue";
    async function queue() {
      const { data } = await sb.from("transactions").select("*, profiles(email, risk_level)").eq("type", "withdraw").eq("status", "pending").order("created_at");
      const rows = data || [];
      const sum = rows.reduce((a, t) => a + Math.abs(t.amount), 0);
      const flags = rows.length ? await RS.rpc("admin_withdraw_flags", { p_ids: rows.map((t) => t.id) }).catch(() => ({})) : {};
      RS.$("#f-body").innerHTML = `<p class="muted" style="margin-bottom:8px">${rows.length} saque(s) aguardando · ${M(sum)}. Fila rápida = sem risco e abaixo do limite; manual = motivos ao lado; 2 aprovadores = valor alto.</p>` +
        table(["#", "Jogador", "Valor", "Pedido em", "Fila", "Motivos", ""], rows.map((t) => [t.id,
          `<a href="#" data-open-user="${t.user_id}" style="color:var(--primary)">${esc(t.profiles?.email || "")}</a><br><small>risco ${esc(t.profiles?.risk_level || "")}</small>`,
          `<b>${M(Math.abs(t.amount))}</b>`, RS.date(t.created_at),
          `<span class="badge ${(LEVEL[t.review_level] || ["", ""])[1]}">${(LEVEL[t.review_level] || ["Manual"])[0]}</span>${t.first_approver ? "<br><small>1ª aprovação feita</small>" : ""}`,
          `<small>${esc(t.review_notes || "-")}</small>${t.payout_status ? `<br><span class="badge ${t.payout_status === "failed" ? "b-lost" : "b-pending"}">${PAYOUT[t.payout_status]}</span>${t.payout_error ? ` <small>${esc(t.payout_error)}</small>` : ""}` : ""}${t.pix_key ? `<br><small>PIX (${esc(t.pix_key_type)}): <b>${esc(t.pix_key)}</b></small> <button class="btn sm btn-outline" data-copy="${esc(t.pix_key)}">Copiar</button>${(flags[t.id] || []).map((x) => x.replace(/^IP igual a: (.+)$/, (_, n) => `IP igual a ${n.split(", ").length} conta(s)`)).map((x) => `<br><span class="badge ${/^(Chave \S+, não é o CPF|IP igual|Ganhou)/.test(x) ? "b-pending" : "b-lost"}" style="white-space:normal;text-align:left">⚠️ ${esc(x)}</span>`).join("")}` : "<br><small>sem chave PIX informada</small>"}`,
          t.payout_status === "sending" ? "<small>Enviando pelo gateway…</small>" : can("finance.manage") ? `<button class="btn sm btn-green" data-ok="${t.id}">${t.review_level === "dupla" && !t.first_approver ? "1ª aprovação" : "Aprovar e pagar"}</button><button class="btn sm danger" data-no="${t.id}">Recusar</button>` : ""]),
          "Nenhum saque na fila.");
    }
    async function all() {
      const { data } = await sb.from("transactions").select("*, profiles(email)").in("type", ["deposit", "withdraw"]).order("created_at", { ascending: false }).limit(300);
      RS.$("#f-body").innerHTML = table(["#", "Usuário", "Tipo", "Método", "Valor", "Taxa", "Data", "Status", ""], (data || []).map((t) => [t.id,
        `<a href="#" data-open-user="${t.user_id}" style="color:var(--primary)">${esc(t.profiles?.email || "")}</a>`, t.type === "deposit" ? "Depósito" : "Saque", esc(t.method || "PIX") + (t.gateway ? `<br><small>${esc(t.gateway)}${t.provider_id ? " #" + esc(t.provider_id) : ""}</small>` : t.pix_key ? `<br><small>${esc(t.pix_key)}</small>` : ""),
        M(Math.abs(t.amount)), t.fee ? M(t.fee) : "-", RS.date(t.created_at), badge(t.status),
        t.status === "pending" && can("finance.manage") ? `<button class="btn sm" data-ok="${t.id}">Aprovar</button><button class="btn sm danger" data-no="${t.id}">Recusar</button>`
          : t.type === "deposit" && t.status === "done" && can("chargeback.manage") ? `<button class="btn sm btn-outline danger" data-cbtx="${t.id}">Contestação</button>` : ""]), "Nenhuma transação.");
    }
    async function rec() {
      const to = new Date(Date.now() + 60000), from = new Date(); from.setDate(from.getDate() - 29); from.setHours(0, 0, 0, 0);
      const r = await RS.rpc("admin_reconciliation", { p_from: from.toISOString(), p_to: to.toISOString() });
      const tot = r.days.reduce((a, d) => ({ dep: a.dep + +d.deposits, wd: a.wd + +d.withdrawals, fee: a.fee + +d.fees, net: a.net + +d.net }), { dep: 0, wd: 0, fee: 0, net: 0 });
      RS.$("#f-body").innerHTML = `<div class="kpis">${[["Entradas (30 dias)", M(tot.dep)], ["Saídas (30 dias)", M(tot.wd)], ["Taxas de gateway", M(tot.fee)], ["Resultado de caixa", M(tot.net), tot.net >= 0],
          ["Saldo retido (jogadores)", M(r.retained)], ["Saques pendentes", M(r.pending_withdrawals)], ["Depósitos pendentes", M(r.pending_deposits)],
          ["Divergências de saldo", r.ledger_diff, r.ledger_diff ? false : true]].map(([k, v, ok]) => `<div class="kpi ${ok === true ? "pos" : ok === false ? "neg" : ""}"><small>${k}</small><b>${v}</b></div>`).join("")}</div>
        <div class="filters"><button class="btn btn-outline" id="rec-csv">Exportar CSV</button><small class="muted">Confira estes totais com o extrato do gateway de pagamento. Divergências de saldo aparecem em Alertas.</small></div>` +
        table(["Dia", "Depósitos", "Qtd.", "Saques", "Qtd.", "Taxas", "Líquido"], r.days.map((d) => [d.day.split("-").reverse().join("/"), M(d.deposits), d.deposits_n, M(d.withdrawals), d.withdrawals_n, M(d.fees),
          `<span class="${d.net >= 0 ? "pos" : "neg"}">${M(d.net)}</span>`]), "Sem movimentação no período.");
      RS.$("#rec-csv").onclick = () => csv("reconciliacao.csv", [["dia", "depositos", "qtd_depositos", "saques", "qtd_saques", "taxas", "liquido"],
        ...r.days.map((d) => [d.day, d.deposits, d.deposits_n, d.withdrawals, d.withdrawals_n, d.fees, d.net])]);
    }
    const PAYOUT = { queued: "Automático: na fila do gateway", sending: "Automático: enviando", sent: "Automático: pago", failed: "Automático falhou: pagar manualmente" };
    const AUTO_KEYS = ["withdraw_auto", "withdraw_auto_max", "bet_alert_email", "bet_alert_amount"];
    async function auto() {
      const [{ data: st }, { data: a, error }] = await Promise.all([sb.from("settings").select("key, value").in("key", AUTO_KEYS), sb.rpc("admin_automation")]);
      if (error) { RS.$("#f-body").innerHTML = `<div class="panel">${esc(error.message)}</div>`; return; }
      const v = Object.fromEntries((st || []).map((x) => [x.key, x.value]));
      const pay = a.status?.payout || {}, mail = a.status?.email || {}, edit = can("settings.manage");
      const dis = edit ? "" : "disabled";
      RS.$("#f-body").innerHTML = `<div class="panel"><h3>Saque automático</h3>
          <p class="small">Saques sem risco (fila rápida) até o valor abaixo são enviados por PIX pelo gateway, sem aprovação manual. Os outros continuam na fila.</p>
          <label class="small">Ligado</label><select class="input" id="au-on" ${dis}><option value="true" ${v.withdraw_auto ? "selected" : ""}>Sim</option><option value="false" ${!v.withdraw_auto ? "selected" : ""}>Não</option></select>
          <label class="small">Valor máximo automático (R$)</label><input class="input" id="au-max" type="number" min="0" step="1" value="${Number(v.withdraw_auto_max ?? 0)}" ${dis}>
          <p class="small">Gateway de saque: <b>${pay.provider ? esc(pay.provider) : "não configurado"}</b>${pay.provider ? "" : " — os saques automáticos ficam aguardando na fila até um gateway ser ligado."}${pay.error ? ` <span class="badge b-lost">${esc(pay.error)}</span>` : ""}<br>
            Na fila automática: <b>${a.queued}</b> · Pagos automaticamente (24 h): <b>${a.sent_today}</b></p></div>
        <div class="panel"><h3>Alerta de aposta por e-mail</h3>
          <p class="small">Cada aposta a partir do valor abaixo manda um e-mail com jogador, valor, odd e seleções.</p>
          <label class="small">E-mail (vários: separe por vírgula)</label><input class="input" id="au-mail" type="text" placeholder="voce@exemplo.com" value="${esc(v.bet_alert_email || "")}" ${dis}>
          <label class="small">Aposta a partir de (R$)</label><input class="input" id="au-amt" type="number" min="0" step="1" value="${Number(v.bet_alert_amount ?? 0)}" ${dis}>
          <p class="small">Envio de e-mail: <b>${mail.configured ? "Resend ligado" : "não configurado"}</b>${mail.configured ? "" : " — os alertas ficam guardados e saem quando a chave do Resend for salva."}</p>
          ${edit ? `<button class="btn btn-green" id="au-save">Salvar</button> <button class="btn btn-outline" id="au-test">Enviar e-mail de teste</button>` : ""}</div>
        <div class="panel"><h3>Últimos e-mails</h3>${table(["Data", "Para", "Assunto", "Status"], a.emails.map((e) => [new Date(e.created_at).toLocaleString("pt-BR"), esc(e.to_email), esc(e.subject),
          e.sent_at ? `<span class="badge b-won">Enviado</span>` : e.error ? `<span class="badge b-lost">Erro</span> <small>${esc(e.error)}</small>` : `<span class="badge b-pending">Pendente</span>`]))}</div>`;
      if (!edit) return;
      RS.$("#au-save").onclick = async () => {
        const mailv = RS.$("#au-mail").value.trim();
        if (mailv && !mailv.split(",").every((m) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.trim()))) { RS.toast("E-mail inválido", "error"); return; }
        const vals = { withdraw_auto: RS.$("#au-on").value === "true", withdraw_auto_max: Number(RS.$("#au-max").value) || 0, bet_alert_email: mailv, bet_alert_amount: Number(RS.$("#au-amt").value) || 0 };
        for (const [k, val] of Object.entries(vals)) {
          if (JSON.stringify(v[k]) === JSON.stringify(val)) continue;
          const { error: er } = await sb.rpc("admin_set_setting", { p_key: k, p_value: val });
          if (er) { RS.toast(er.message, "error"); return; }
        }
        RS.toast("Automação salva", "ok"); auto();
      };
      RS.$("#au-test").onclick = async () => { if (await act("admin_email_test", {}, "E-mail de teste na fila (sai em até 1 min)")) auto(); };
    }
    const load = () => (view === "queue" ? queue() : view === "all" ? all() : view === "auto" ? auto() : rec());
    RS.$("#f-tabs").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; view = b.dataset.v; RS.$$("#f-tabs .chip").forEach((x) => x.classList.toggle("active", x === b)); load(); };
    RS.$("#f-body").onclick = async (e) => {
      const cbt = e.target.closest("[data-cbtx]");
      if (cbt) {
        const f = await ask("Registrar contestação do depósito #" + cbt.dataset.cbtx, [{ name: "reason", label: "Motivo (ex.: PIX contestado no banco, MED)", type: "textarea", required: true }], "Registrar");
        if (f && await act("admin_chargeback_open", { p_tx: +cbt.dataset.cbtx, p_reason: f.reason }, "Contestação registrada")) load();
        return;
      }
      const cp = e.target.closest("button[data-copy]");
      if (cp) { e.preventDefault(); navigator.clipboard.writeText(cp.dataset.copy).then(() => RS.toast("Chave copiada", "ok")); return; }
      const b = e.target.closest("button[data-ok],button[data-no]");
      if (!b) return;
      const approve = !!b.dataset.ok;
      if (!confirm(approve ? "Aprovar esta transação? Para saque, faça o PIX ao jogador antes de confirmar." : "Recusar? Em saque, o valor volta para o saldo do jogador.")) return;
      if (await act("admin_review_transaction", { p_tx: +(b.dataset.ok || b.dataset.no), p_approve: approve }, approve ? "Aprovação registrada" : "Recusado")) load();
    };
    await load();
  }

  // ---------- APOSTAS E JOGOS ----------
  async function sports() {
    const { can, act, table, head, badge } = A();
    const manage = can("sports.manage");
    main().innerHTML = head("Apostas e jogos") + `
      <div class="tabs-sm" id="sp-tabs"><button class="chip active" data-v="matches">Jogos</button><button class="chip" data-v="bets">Bilhetes</button><button class="chip" data-v="exp">Exposição</button>${manage ? `<button class="chip" data-v="odds">Gerenciar odds</button>` : ""}</div>
      <div id="sp-matches">
        ${manage ? `<div class="panel" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
          <button class="btn btn-primary" id="sync-odds">Buscar jogos e odds reais (API)</button>
          <small class="muted" id="sync-msg">Atualiza jogos, odds, placares e paga bilhetes encerrados. Também roda sozinho a cada 2 min (ao vivo) e 6 h.</small></div>
        <form id="match-form" class="form-grid panel">
          <input name="sport" class="input" placeholder="Esporte" value="Futebol" required>
          <input name="league" class="input" placeholder="Campeonato" required>
          <input name="home" class="input" placeholder="Time da casa" required>
          <input name="away" class="input" placeholder="Visitante" required>
          <input name="starts_at" type="datetime-local" class="input" required>
          <input name="odd_home" type="number" step="0.01" min="1.01" class="input" placeholder="Odd casa" required>
          <input name="odd_draw" type="number" step="0.01" min="1.01" class="input" placeholder="Odd empate (opcional)">
          <input name="odd_away" type="number" step="0.01" min="1.01" class="input" placeholder="Odd fora" required>
          <button class="btn btn-primary">Adicionar jogo</button></form>` : ""}
        <div id="m-list"></div></div>
      <div id="sp-bets" hidden></div><div id="sp-exp" hidden></div><div id="sp-odds" hidden></div>`;
    async function matches() {
      const { data } = await sb.from("matches").select("*").order("starts_at", { ascending: false }).limit(150);
      RS.$("#m-list").innerHTML = table(["Jogo", "Data", "Odds", "Status", manage ? "Ações" : ""], (data || []).map((m) => [
        `<small>${esc(m.league)}</small><br>${esc(m.home)} x ${esc(m.away)}`, RS.date(m.starts_at),
        `${m.odd_home} / ${m.odd_draw ?? "-"} / ${m.odd_away}`,
        `${badge(m.status)}${m.result ? " " + m.result : ""}${m.score_home != null ? `<br><small>${m.score_home} x ${m.score_away}</small>` : ""}
         ${m.locked ? `<br><small class="neg">🔒 Suspenso</small>` : new Date(m.suspended_until) > new Date() ? `<br><small class="neg">⏸ ${esc(m.suspend_reason || "Suspenso")}</small>` : ""}`,
        !manage ? "" : m.status === "settled" || m.status === "canceled" ? "" : `
          <button class="btn sm" data-st="${m.id}" data-v="${m.status === "live" ? "open" : "live"}">${m.status === "live" ? "Tirar do ao vivo" : "Ao vivo"}</button>
          <button class="btn sm ${m.locked ? "" : "danger"}" data-lock="${m.id}" data-v="${m.locked ? "0" : "1"}">${m.locked ? "Liberar" : "Suspender"}</button>
          <button class="btn sm" data-res="${m.id}" data-r="home">Casa</button>${m.odd_draw ? `<button class="btn sm" data-res="${m.id}" data-r="draw">Empate</button>` : ""}<button class="btn sm" data-res="${m.id}" data-r="away">Fora</button>
          <button class="btn sm danger" data-void="${m.id}">Anular mercado</button>
          <button class="btn sm danger" data-del="${m.id}">Excluir</button>`]), "Nenhum jogo.");
    }
    let betN = 200;
    async function bets(more) {
      betN = more ? betN + 200 : 200;
      const { data, count, error } = await sb.from("bets").select("*, profiles(email), bet_selections(count)", { count: "exact" }).order("created_at", { ascending: false }).limit(betN);
      if (error) { RS.$("#sp-bets").innerHTML = `<p class="empty">Não foi possível carregar os bilhetes (${esc(error.message)}). <button class="btn sm" id="b-retry">Tentar de novo</button></p>`; return; }
      RS.$("#sp-bets").innerHTML = (manage ? `<div class="filters"><button class="btn btn-outline danger sm" id="b-cancel">Cancelar selecionados (reembolsa)</button></div>` : "") + table(["", "#", "Usuário", "Jogos", "Aposta", "Odd", "Retorno", "Status", "Data", ""], (data || []).map((b) => [
        manage && b.status === "pending" ? `<input type="checkbox" data-bc="${b.id}">` : "", b.id, `<a href="#users" data-open-user="${b.user_id}" style="color:var(--primary)">${esc(b.profiles?.email || "")}</a>`, b.bet_selections[0]?.count,
        M(b.stake), b.total_odd, M(b.status === "cashout" ? b.cashout_amount : b.potential), betBadge(b), RS.date(b.created_at), `<button class="btn sm" data-bv="${b.id}">Abrir</button>`]), "Nenhum bilhete.")
        + ((data?.length || 0) < (count || 0) ? `<button class="btn btn-outline w-full" id="b-more" style="margin-top:10px">Carregar mais (${count - data.length})</button>` : "");
    }
    const MKN = { "1x2": "Resultado Final", dc: "Chance Dupla", ou15: "Gols 1,5", ou25: "Gols 2,5", ou35: "Gols 3,5", btts: "Ambas Marcam", dnb: "Empate Anula", ht1x2: "Resultado 1º Tempo", btts1: "Ambas Marcam 1º T", btts2: "Ambas Marcam 2º T", ou05: "Gols 0,5", ou45: "Gols 4,5", ou55: "Gols 5,5", c1x2: "Escanteios 1X2", s1x2: "Chutes 1X2", t1x2: "Chutes no Gol 1X2", eg: "Gols exatos", cs: "Placar exato", bb: "Criar Aposta" };
    const mkLabel = (k, m) => MKN[k] || (/^ou\d{4,}$/.test(k) ? `Pontos ${+k.slice(2) / 10}` : /^hc[mp]\d+$/.test(k) ? `Handicap casa ${k[2] === "m" ? "-" : "+"}${+k.slice(3) / 10}` : /^co\d+$/.test(k) ? `Escanteios ${+k.slice(2) / 10}` : /^k\d+$/.test(k) ? `Cartões ${+k.slice(1) / 10}` : /^(hto|gh|ga|ch|ca|kh|ka|sh|sa)\d+$/.test(k) ? `${{ hto: "Gols 1º T", gh: "Gols", ga: "Gols", ch: "Escanteios", ca: "Escanteios", kh: "Cartões", ka: "Cartões", sh: "Chutes", sa: "Chutes" }[k.replace(/\d+$/, "")]}${k === "hto" || /^hto/.test(k) ? "" : ` ${(k[1] === "h" ? m?.home : m?.away) || (k[1] === "h" ? "casa" : "fora")}`} ${+k.replace(/^[a-z]+/, "") / 10}` : /^(fo|th)\d+$/.test(k) ? `${k[0] === "f" ? "Faltas" : "Laterais"} ${+k.slice(2) / 10}` : /^[st]\d+$/.test(k) ? `${k[0] === "s" ? "Chutes" : "Chutes no gol"} ${+k.slice(1) / 10}` : k);
    const PICK = { draw: "Empate", over: "Mais", under: "Menos", yes: "Sim", no: "Não", "1x": "Casa ou empate", "12": "Casa ou fora", x2: "Empate ou fora" };
    const pickName = (mk, p, m) => mk === "bb"
      ? p.split("|").map((l) => { const [k, v] = l.split(":"); return `${mkLabel(k, m)}: ${pickName(k, v, m)}`; }).join(" + ")
      : mk === "cs" ? `${p[1]} - ${p[2]}`: mk === "eg" ? `Exatamente ${p.slice(1)}` : p === "home" ? m.home : p === "away" ? m.away : PICK[p] || p;
    const SEL = [["pending", "Pendente"], ["won", "Ganhou"], ["lost", "Perdeu"], ["canceled", "Devolvida (odd 1)"]];
    async function openBet(id) {
      const { data: b, error } = await sb.from("bets").select("*, profiles(email), bet_selections(*, matches(home, away, league, status, score_home, score_away, result, starts_at))").eq("id", id).single();
      if (error || !b) { RS.toast("Bilhete não encontrado", "error"); return; }
      const sels = b.bet_selections.sort((x, y) => x.id - y.id), edit = manage && b.status !== "cashout";
      const m = RS.modal(`<h3>Bilhete #${b.id} ${betBadge(b)}</h3>
        <p class="muted">${esc(b.profiles?.email || "")} · ${RS.date(b.created_at)}${b.status === "cashout" ? ` · cash out de ${M(b.cashout_amount)}` : ""}</p>
        <p>Aposta <b>${M(b.stake)}</b> · Odd <b>${b.total_odd}</b> · Retorno <b>${M(b.potential)}</b></p>
        <div class="bv-list">${sels.map((s) => { const g = s.matches || {}; return `<div class="bv-sel" style="border:1px solid var(--line,#e3e6ee);border-radius:10px;padding:10px;margin:8px 0">
          <small class="muted">${esc(g.league || "")} · ${RS.date(g.starts_at)} · ${badge(g.status)}${g.score_home != null ? ` ${g.score_home} x ${g.score_away}` : ""}</small>
          <div><b>${esc(g.home || "")} x ${esc(g.away || "")}</b></div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:4px">
            <span>${esc(mkLabel(s.market, g))}: <b>${esc(pickName(s.market, s.pick, g))}</b> @ <b>${s.odd}</b></span>
            ${edit ? `<select class="input" data-sel="${s.id}" data-odd="${s.odd}" data-was="${s.status}" style="width:auto">${SEL.map(([v, t]) => `<option value="${v}" ${v === s.status ? "selected" : ""}>${t}</option>`).join("")}</select>` : badge(s.status === "canceled" ? "canceled" : s.status, s.status === "canceled" ? "Devolvida" : null)}
          </div></div>`; }).join("")}</div>
        ${edit ? `<p id="bv-prev" class="muted" style="margin:10px 0"></p>
          <form id="bv-f"><label>Motivo (fica na auditoria e o jogador recebe aviso)<textarea class="input" name="r" rows="2" required></textarea></label>
          <button class="btn btn-primary w-full" id="bv-save" disabled>Salvar correção</button></form>` : ""}`);
      if (!edit) return;
      const paid = b.status === "won" ? +b.potential : b.status === "canceled" ? +b.stake : 0;
      const calc = () => {
        const st = RS.$$("[data-sel]", m).map((x) => [x.value, +x.dataset.odd]);
        const live = st.filter(([v]) => v !== "canceled");
        const odd = live.reduce((a, [, o]) => a * o, 1), pot = live.length ? Math.round(b.stake * odd * 100) / 100 : +b.stake;
        const status = !live.length ? "canceled" : st.some(([v]) => v === "lost") ? "lost" : st.some(([v]) => v === "pending") ? "pending" : "won";
        const now = status === "won" ? pot : status === "canceled" ? +b.stake : 0, diff = Math.round((now - paid) * 100) / 100;
        RS.$("#bv-prev", m).innerHTML = `Novo: ${badge(status)} · Odd <b>${odd.toFixed(2)}</b> · Retorno <b>${M(pot)}</b> · Saldo do jogador: <b class="${diff < 0 ? "neg" : ""}">${diff > 0 ? "+" : ""}${M(diff)}</b>`;
        RS.$("#bv-save", m).disabled = !RS.$$("[data-sel]", m).some((x) => x.value !== x.dataset.was);
      };
      m.addEventListener("change", (e) => { if (e.target.dataset.sel) calc(); });
      calc();
      RS.$("#bv-f", m).onsubmit = async (e) => {
        e.preventDefault();
        const changes = RS.$$("[data-sel]", m).filter((x) => x.value !== x.dataset.was).map((x) => ({ id: +x.dataset.sel, status: x.value }));
        if (!changes.length || !confirm("Salvar a correção? O saldo do jogador será ajustado agora.")) return;
        RS.$("#bv-save", m).disabled = true;
        if (await act("admin_bet_edit", { p_bet: b.id, p_changes: changes, p_reason: e.target.r.value }, "Bilhete corrigido")) { m.remove(); bets(); }
        else RS.$("#bv-save", m).disabled = false;
      };
    }
    // Gerenciar odds: % sobre a odd da fonte por mercado e resultado (-5 = 5% menor)
    const MKS = [["1x2", "Vencedor do Encontro", [["home", "Casa"], ["draw", "Empate"], ["away", "Fora"]]],
      ["dc", "Chance Dupla", [["1x", "Casa ou empate"], ["12", "Casa ou fora"], ["x2", "Empate ou fora"]]],
      ["dnb", "Empate anula aposta", [["home", "Casa"], ["away", "Fora"]]],
      ["btts", "Ambas as equipes marcam", [["yes", "Sim"], ["no", "Não"]]],
      ...["0,5", "1,5", "2,5", "3,5", "4,5", "5,5"].map((l) => [`ou${l.replace(",", "")}`, `Total de gols ${l}`, [["over", `Mais de ${l}`], ["under", `Menos de ${l}`]]])];
    let oaMk = "1x2";
    async function oddsAdjust() {
      const box = RS.$("#sp-odds");
      const { data } = await sb.from("settings").select("value").eq("key", "odds_adjust").maybeSingle();
      let cfg = data?.value || {};
      const draw = () => {
        const m = MKS.find((x) => x[0] === oaMk);
        box.innerHTML = `<div class="panel" style="max-width:520px">
          <p class="muted small" style="margin-bottom:10px">Ajuste em % sobre a odd da fonte: -5 deixa a odd 5% menor. Vale na hora para os jogos abertos e ao vivo e continua nas próximas atualizações. Inativo = odd da fonte.</p>
          <label><b>Selecione um mercado:</b><select class="input" id="oa-mk">${MKS.map(([k, t]) => `<option value="${k}" ${k === oaMk ? "selected" : ""}>${t}</option>`).join("")}</select></label>
          ${m[2].map(([p, t]) => { const e = cfg[oaMk]?.[p] || {}; return `<div style="margin-top:14px"><b>${t}</b>
            <div style="display:flex;gap:6px;margin-top:6px"><input class="input" type="number" step="0.5" min="-50" max="50" data-pct="${p}" value="${e.pct ?? 0}" style="margin:0;flex:1"><button class="btn btn-green" data-ok="${p}" title="Salvar e ativar">✓</button></div>
            <div style="display:flex;gap:6px;margin-top:6px;align-items:center"><span class="input" style="margin:0;flex:1;background:var(--bg2,#eef0f4)">${e.on ? "Ativo" : "Inativo"}</span>
              <button class="btn ${e.on ? "btn-outline danger" : "btn-primary"}" data-on="${p}">${e.on ? "Desativar" : "Ativar"}</button></div></div>`; }).join("")}</div>`;
      };
      const save = async (p, patch) => {
        const next = JSON.parse(JSON.stringify(cfg));
        next[oaMk] = next[oaMk] || {};
        next[oaMk][p] = { pct: 0, on: false, ...next[oaMk][p], ...patch };
        if (await act("admin_set_odds_adjust", { p_value: next }, "Odds atualizadas")) { cfg = next; draw(); }
      };
      box.onchange = (e) => { if (e.target.id === "oa-mk") { oaMk = e.target.value; draw(); } };
      box.onclick = (e) => {
        const ok = e.target.closest("[data-ok]"), on = e.target.closest("[data-on]");
        if (ok) {
          const v = Number(RS.$(`[data-pct="${ok.dataset.ok}"]`, box).value);
          if (!Number.isFinite(v) || Math.abs(v) > 50) { RS.toast("Use um valor entre -50 e 50", "error"); return; }
          save(ok.dataset.ok, { pct: v, on: true });
        } else if (on) save(on.dataset.on, { on: !cfg[oaMk]?.[on.dataset.on]?.on });
      };
      draw();
    }
    RS.$("#sp-tabs").onclick = (e) => {
      const b = e.target.closest("[data-v]");
      if (!b) return;
      RS.$$("#sp-tabs .chip").forEach((x) => x.classList.toggle("active", x === b));
      RS.$("#sp-matches").hidden = b.dataset.v !== "matches";
      RS.$("#sp-bets").hidden = b.dataset.v !== "bets";
      RS.$("#sp-exp").hidden = b.dataset.v !== "exp";
      RS.$("#sp-odds").hidden = b.dataset.v !== "odds";
      if (b.dataset.v === "odds") oddsAdjust();
      if (b.dataset.v === "bets") bets();
      if (b.dataset.v === "exp") exposure();
    };
    async function exposure() {
      const rows = await RS.rpc("admin_exposure");
      RS.$("#sp-exp").innerHTML = `<p class="muted" style="margin-bottom:8px">Quanto a casa paga em cada resultado, somando os bilhetes em aberto. Suspenda ou anule jogos com exposição alta.</p>` +
        table(["Jogo", "Bilhetes", "Apostado", "Paga se 1", "Paga se X", "Paga se 2", "Pior caso", ""], rows.map((m) => [
          `<small>${esc(m.league)}</small><br>${esc(m.home)} x ${esc(m.away)} ${badge(m.status)}`, m.bets, M(m.staked), M(m.pay_home), M(m.pay_draw), M(m.pay_away),
          `<b class="${m.worst > m.staked ? "neg" : ""}">${M(m.worst)}</b>`,
          manage ? `<button class="btn sm ${m.locked ? "" : "danger"}" data-lock="${m.id}" data-v="${m.locked ? "0" : "1"}">${m.locked ? "Liberar" : "Suspender"}</button>` : ""]), "Nenhum bilhete em aberto.");
    }
    RS.$("#sp-exp").onclick = async (e) => {
      const b = e.target.closest("[data-lock]");
      if (b && await act("admin_match_set", { p_match: +b.dataset.lock, p_locked: b.dataset.v === "1" }, "Atualizado")) exposure();
    };
    RS.$("#sp-bets").onclick = async (e) => {
      const bv = e.target.closest("[data-bv]");
      if (bv) return openBet(+bv.dataset.bv);
      if (e.target.id === "b-more") { e.target.disabled = true; return bets(true); }
      if (e.target.id === "b-retry") return bets();
      if (e.target.id !== "b-cancel") return;
      const ids = RS.$$("[data-bc]:checked").map((x) => +x.dataset.bc);
      if (!ids.length) { RS.toast("Marque os bilhetes", "error"); return; }
      const v = await A().ask(`Cancelar ${ids.length} bilhete(s)`, [{ name: "r", label: "Motivo (o valor apostado volta para o jogador)", type: "textarea", required: true }]);
      if (v && await act("admin_cancel_bets", { p_bets: ids, p_reason: v.r }, "Bilhetes cancelados")) bets();
    };
    RS.$("#m-list").onclick = async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.void) {
        const v = await A().ask("Anular mercado", [{ name: "r", label: "Motivo (erro de odd, jogo adiado…). Seleções deste jogo viram odd 1; bilhetes simples são reembolsados.", type: "textarea", required: true }]);
        if (v && await act("admin_void_match", { p_match: +b.dataset.void, p_reason: v.r }, "Mercado anulado")) matches();
        return;
      }
      if (b.dataset.res && confirm("Confirmar resultado? Os bilhetes serão pagos agora. Apostas de escanteios, cartões e chutes serão devolvidas (as estatísticas salvas podem ser parciais do ao vivo).")) {
        // estatísticas gravadas durante o ao vivo são parciais: na liquidação manual não valem
        const { error } = await sb.from("matches").update({ corners_home: null, corners_away: null, cards_home: null, cards_away: null,
          shots_home: null, shots_away: null, sot_home: null, sot_away: null }).eq("id", +b.dataset.res);
        if (error) RS.toast(error.message, "error");
        else if (await act("settle_match", { p_match: +b.dataset.res, p_result: b.dataset.r }, "Jogo liquidado")) matches();
      }
      if (b.dataset.lock && await act("admin_match_set", { p_match: +b.dataset.lock, p_locked: b.dataset.v === "1" }, "Atualizado")) matches();
      if (b.dataset.st && await act("admin_match_set", { p_match: +b.dataset.st, p_status: b.dataset.v }, "Atualizado")) matches();
      if (b.dataset.del && confirm("Excluir jogo?")) {
        const { error } = await sb.from("matches").delete().eq("id", b.dataset.del);
        RS.toast(error ? "Jogo tem apostas — não pode ser excluído" : "Excluído", error ? "error" : "ok");
        matches();
      }
    };
    RS.$("#match-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      f.starts_at = new Date(f.starts_at).toISOString();
      if (!f.odd_draw) f.odd_draw = null;
      const { error } = await sb.from("matches").insert(f);
      RS.toast(error ? RS.err(error) : "Jogo adicionado", error ? "error" : "ok");
      if (!error) { e.target.reset(); matches(); }
    });
    RS.$("#sync-odds")?.addEventListener("click", async () => {
      const btn = RS.$("#sync-odds");
      btn.disabled = true; RS.$("#sync-msg").textContent = "Buscando…";
      const { data, error } = await sb.functions.invoke("sync-odds");
      btn.disabled = false;
      if (error || data?.error) { RS.$("#sync-msg").textContent = "Erro: " + (data?.error || error.message); return; }
      RS.$("#sync-msg").textContent = `${data.jogos_atualizados} jogos atualizados, ${data.jogos_liquidados} liquidados`
        + (data.creditos_restantes != null ? ` · ${data.creditos_restantes} consultas restantes na API` : "")
        + (data.errors?.length ? ` · avisos: ${data.errors.join("; ")}` : "");
      matches();
    });
    await matches();
  }


  // ---------- RISCO, KYC E CONTESTAÇÕES ----------
  const DOC = { rg: "RG", cnh: "CNH", comprovante: "Comprovante de residência", selfie: "Selfie com documento" };
  async function risk() {
    const { can, act, ask, table, head, badge } = A();
    const tabs = [["kyc", "Fila de KYC", "kyc.view"], ["susp", "Apostas suspeitas", "alerts.view"], ["cb", "Contestações (chargeback)", "chargeback.manage"]].filter((t) => can(t[2]));
    main().innerHTML = head("Risco e KYC") + `<div class="tabs-sm" id="r-tabs">${tabs.map(([v, t], i) => `<button class="chip ${i ? "" : "active"}" data-v="${v}">${t}</button>`).join("")}</div><div id="r-body"></div>`;
    let view = tabs[0]?.[0], kst = "em_analise";
    async function kyc() {
      const { data } = await sb.from("kyc_documents").select("*, profiles(email, kyc_status)").eq("status", kst).order("created_at", { ascending: kst === "em_analise" }).limit(200);
      RS.$("#r-body").innerHTML = `<div class="filters"><select class="input" id="k-st"><option value="em_analise">Em análise</option><option value="aprovado">Aprovados</option><option value="rejeitado">Rejeitados</option></select>
        <small class="muted">O KYC do jogador fica aprovado com RG ou CNH + comprovante aprovados. Sem KYC, o saque vai para revisão manual.</small></div>` +
        table(["#", "Jogador", "Documento", "Enviado em", "Status", "Motivo", ""], (data || []).map((d) => [d.id,
          `<a href="#" data-open-user="${d.user_id}" style="color:var(--primary)">${esc(d.profiles?.email || "")}</a><br><small>KYC ${esc((d.profiles?.kyc_status || "").replace("_", " "))}</small>`,
          DOC[d.doc_type] || d.doc_type, RS.date(d.created_at), badge(d.status), `<small>${esc(d.reason || "-")}</small>`,
          `<button class="btn sm btn-outline" data-view="${esc(d.path)}">Ver arquivo</button>` + (d.status === "em_analise" && can("kyc.manage")
            ? `<button class="btn sm btn-green" data-kok="${d.id}">Aprovar</button><button class="btn sm danger" data-kno="${d.id}">Rejeitar</button>` : "")]), "Nenhum documento.");
      RS.$("#k-st").value = kst;
      RS.$("#k-st").onchange = (e) => { kst = e.target.value; kyc(); };
    }
    async function susp() {
      const rows = await RS.rpc("admin_suspicious_bets", { p_days: 7 }).catch((e) => { RS.toast(e.message, "error"); return []; });
      RS.$("#r-body").innerHTML = `<p class="muted" style="margin-bottom:8px">Bilhetes dos últimos 7 dias com padrão de risco: múltiplas de odd alta, valor muito acima da média do jogador, apostas nos dois lados do mesmo jogo e contas ligadas (mesmo IP/dispositivo) no mesmo palpite.</p>` +
        table(["#", "Jogador", "Valor", "Odd", "Retorno", "Status", "Data", "Motivos"], rows.map((b) => [b.id,
          `<a href="#" data-open-user="${b.user_id}" style="color:var(--primary)">${esc(b.email || "")}</a><br><small>risco ${esc(b.risk_level)}</small>`,
          M(b.stake), (+b.total_odd).toFixed(2), M(b.potential), badge(b.status), RS.date(b.created_at), b.reasons.map((r) => `<span class="badge b-rejected">${esc(r)}</span>`).join(" ")]), "Nenhuma aposta suspeita.");
    }
    async function cb() {
      const { data } = await sb.from("chargebacks").select("*, profiles(email)").order("created_at", { ascending: false }).limit(200);
      RS.$("#r-body").innerHTML = `<div class="filters"><button class="btn btn-primary" id="cb-new">Registrar contestação</button>
        <small class="muted">Ao registrar, o valor é debitado do saldo disponível, o risco do jogador vira Alto e os saques dele vão para revisão manual. Se o caso for ganho pelo jogador, o valor volta ao saldo.</small></div>` +
        table(["#", "Jogador", "Depósito", "Valor", "Recuperado", "Motivo", "Status", "Data", ""], (data || []).map((c) => [c.id,
          `<a href="#" data-open-user="${c.user_id}" style="color:var(--primary)">${esc(c.profiles?.email || "")}</a>`, "#" + c.tx_id, M(c.amount), M(c.recovered),
          `<small>${esc(c.reason)}${c.notes ? "<br>" + esc(c.notes) : ""}</small>`, esc(c.status), RS.date(c.created_at),
          `<button class="btn sm btn-outline" data-cb="${c.id}" data-st="${c.status}">Atualizar</button>`]), "Nenhuma contestação.");
      RS.$("#cb-new").onclick = () => openChargeback();
    }
    async function openChargeback(tx) {
      const f = await ask("Registrar contestação de depósito", [{ name: "tx", label: "Nº do depósito", type: "number", value: tx || "", required: true },
        { name: "reason", label: "Motivo (ex.: PIX contestado no banco, MED)", type: "textarea", required: true }], "Registrar");
      if (f && await act("admin_chargeback_open", { p_tx: +f.tx, p_reason: f.reason }, "Contestação registrada")) load();
    }
    const load = () => (view === "kyc" ? kyc() : view === "susp" ? susp() : view === "cb" ? cb() : (RS.$("#r-body").innerHTML = `<p class="empty">Sem acesso.</p>`));
    RS.$("#r-tabs").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; view = b.dataset.v; RS.$$("#r-tabs .chip").forEach((x) => x.classList.toggle("active", x === b)); load(); };
    RS.$("#r-body").onclick = async (e) => {
      const v = e.target.closest("[data-view]");
      if (v) {
        const { data, error } = await sb.storage.from("kyc").createSignedUrl(v.dataset.view, 120);
        if (error) return RS.toast(error.message, "error");
        return window.open(data.signedUrl, "_blank", "noopener");
      }
      const k = e.target.closest("[data-kok],[data-kno]");
      if (k) {
        const ok = !!k.dataset.kok;
        const f = ok ? {} : await ask("Rejeitar documento", [{ name: "reason", label: "Motivo (o jogador recebe esta mensagem)", type: "textarea", required: true }], "Rejeitar");
        if (f && await act("admin_kyc_review", { p_id: +(k.dataset.kok || k.dataset.kno), p_approve: ok, p_reason: f.reason || null }, ok ? "Documento aprovado" : "Documento rejeitado")) kyc();
        return;
      }
      const c = e.target.closest("[data-cb]");
      if (c) {
        const f = await ask("Atualizar contestação", [{ name: "st", label: "Status", value: c.dataset.st, options: [["aberto", "Aberto"], ["contestado", "Contestado (defesa enviada)"], ["perdido", "Perdido (valor fica com o banco)"], ["ganho", "Ganho pelo jogador (devolve o valor)"]] },
          { name: "notes", label: "Observação", type: "textarea" }], "Salvar");
        if (f && await act("admin_chargeback_update", { p_id: +c.dataset.cb, p_status: f.st, p_notes: f.notes }, "Atualizado")) cb();
      }
    };
    await load();
  }


  // ---------- BÔNUS, CUPONS, INDICAÇÕES E AFILIADOS ----------
  const KIND = { boas_vindas: "Boas-vindas (1º depósito)", deposito: "Bônus de depósito (cupom)", freebet: "Free bet", cashback: "Cashback", cupom: "Cupom de valor fixo" };
  const BST = { aguardando_deposito: "Aguardando depósito", ativo: "Ativo", concluido: "Liberado", expirado: "Expirado", cancelado: "Cancelado" };
  async function bonus() {
    const { can, act, ask, table, head } = A();
    const tabs = [["camp", "Campanhas e cupons", "bonus.view"], ["ub", "Bônus dos jogadores", "bonus.view"], ["aff", "Afiliados", "affiliates.manage"], ["ref", "Indicações", "bonus.view"], ["ban", "Banners do site", "bonus.view"]].filter((t) => can(t[2]));
    main().innerHTML = head("Bônus e marketing") + `<div class="tabs-sm" id="b-tabs">${tabs.map(([v, t], i) => `<button class="chip ${i ? "" : "active"}" data-v="${v}">${t}</button>`).join("")}</div><div id="b-body"></div>`;
    let view = tabs[0]?.[0];
    const body = () => RS.$("#b-body");
    const rule = (c) => [c.fixed > 0 ? M(c.fixed) : "", c.percent > 0 ? `${+c.percent}%` : ""].filter(Boolean).join(" + ") + (c.max_amount ? ` (máx. ${M(c.max_amount)})` : "");
    async function camp() {
      const { data } = await sb.from("bonus_campaigns").select("*").order("created_at", { ascending: false });
      body().innerHTML = (can("bonus.manage") ? `<div class="filters"><button class="btn btn-primary" id="c-new">Nova campanha</button><button class="btn btn-outline" id="c-grant">Bônus manual para jogador</button>
        <small class="muted">Boas-vindas sem código é aplicado sozinho no 1º depósito. Cupons com % ou depósito mínimo entram no próximo depósito.</small></div>` : "") +
        table(["#", "Campanha", "Tipo", "Código", "Valor", "Dep. mín.", "Rollover", "Odd mín.", "Validade", "Usos", "Status", ""], (data || []).map((c) => [c.id, esc(c.name), KIND[c.kind] || c.kind,
          c.code ? `<b>${esc(c.code)}</b>` : "-", rule(c), c.min_deposit > 0 ? M(c.min_deposit) : "-", `${+c.rollover}x`, (+c.min_odd).toFixed(2), `${c.valid_days} dias${c.ends_at ? "<br><small>até " + RS.date(c.ends_at) + "</small>" : ""}`,
          `${c.uses}${c.max_uses ? " / " + c.max_uses : ""}`, c.active ? `<span class="badge b-done">Ativa</span>` : `<span class="badge b-canceled">Pausada</span>`,
          can("bonus.manage") ? `<button class="btn sm btn-outline" data-tg="${c.id}" data-on="${c.active ? 0 : 1}">${c.active ? "Pausar" : "Ativar"}</button>` +
            (c.kind === "cashback" && c.active ? `<button class="btn sm" data-cb="${c.id}">Pagar cashback</button>` : "") : ""]), "Nenhuma campanha criada.");
      RS.$("#c-new")?.addEventListener("click", async () => {
        const f = await ask("Nova campanha de bônus", [
          { name: "name", label: "Nome", required: true },
          { name: "kind", label: "Tipo", options: Object.entries(KIND) },
          { name: "code", label: "Código do cupom (em branco = sem código)", placeholder: "EX.: BEMVINDO100" },
          { name: "fixed", label: "Valor fixo (R$)", type: "number", value: "0" },
          { name: "percent", label: "% do depósito ou das perdas (cashback)", type: "number", value: "0" },
          { name: "max_amount", label: "Bônus máximo (R$)", type: "number" },
          { name: "min_deposit", label: "Depósito mínimo (R$)", type: "number", value: "0" },
          { name: "rollover", label: "Rollover (x o valor do bônus)", type: "number", value: "5" },
          { name: "min_odd", label: "Odd mínima para contar no rollover", type: "number", value: "1.5" },
          { name: "valid_days", label: "Dias para cumprir", type: "number", value: "30" },
          { name: "max_uses", label: "Limite de usos (em branco = sem limite)", type: "number" },
          { name: "ends_at", label: "Encerrar em", type: "datetime-local" }], "Criar campanha");
        if (!f) return;
        if (f.ends_at) f.ends_at = new Date(f.ends_at).toISOString();
        if (await act("admin_save_campaign", { p: f }, "Campanha criada")) camp();
      });
      RS.$("#c-grant")?.addEventListener("click", async () => {
        const f = await ask("Bônus manual", [{ name: "user", label: "ID do jogador", required: true }, { name: "amount", label: "Valor (R$)", type: "number", required: true },
          { name: "rollover", label: "Rollover (x)", type: "number", value: "1" }, { name: "reason", label: "Motivo (fica na auditoria)", type: "textarea", required: true }], "Creditar");
        if (f && await act("admin_grant_bonus", { p_user: f.user.trim(), p_amount: +f.amount, p_rollover: +f.rollover, p_reason: f.reason }, "Bônus creditado")) view === "camp" ? camp() : ub();
      });
    }
    async function ub() {
      const { data } = await sb.from("user_bonuses").select("*, profiles(email), bonus_campaigns(name)").order("created_at", { ascending: false }).limit(300);
      body().innerHTML = table(["#", "Jogador", "Origem", "Valor", "Rollover", "Status", "Expira", ""], (data || []).map((b) => [b.id,
        `<a href="#" data-open-user="${b.user_id}" style="color:var(--primary)">${esc(b.profiles?.email || "")}</a>`,
        esc(b.bonus_campaigns?.name || ({ indicacao: "Indicação", manual: "Manual" })[b.kind] || b.kind), M(b.amount),
        b.wager_required > 0 ? `${M(b.wagered)} / ${M(b.wager_required)}` : "-", BST[b.status] || b.status, b.expires_at ? RS.date(b.expires_at) : "-",
        can("bonus.manage") && ["ativo", "aguardando_deposito"].includes(b.status) ? `<button class="btn sm danger" data-bx="${b.id}">Cancelar</button>` : ""]), "Nenhum bônus concedido.");
    }
    async function aff() {
      const to = new Date(Date.now() + 60000), from = new Date(); from.setDate(from.getDate() - 29); from.setHours(0, 0, 0, 0);
      const rows = await RS.rpc("admin_affiliate_report", { p_from: from.toISOString(), p_to: to.toISOString() }).catch((e) => { RS.toast(e.message, "error"); return []; });
      const MOD = { cpa: "CPA", revshare: "Revenue share", hibrido: "Híbrido" };
      body().innerHTML = `<div class="filters"><button class="btn btn-primary" id="a-new">Novo afiliado</button><small class="muted">Últimos 30 dias. Link do afiliado: ${location.origin}/?aff=CODIGO. CPA conta 1º depósito acima do mínimo; revenue share é % do NGR positivo dos jogadores.</small></div>` +
        table(["Afiliado", "Código / link", "Modelo", "Cliques", "Cadastros", "FTD", "Depósitos", "NGR", "Comissão", ""], rows.map((a) => [esc(a.name),
          `<b>${esc(a.code)}</b><br><small>${location.origin}/?aff=${esc(a.code)}</small>`, `${MOD[a.model]}<br><small>${a.model !== "revshare" ? M(a.cpa_value) + " CPA " : ""}${a.model !== "cpa" ? +a.revshare_pct + "% RS" : ""}</small>`,
          a.clicks, a.signups, `${a.ftd}${a.ftd !== a.ftd_ok ? ` <small>(${a.ftd_ok} válidos)</small>` : ""}`, M(a.deposits), `<span class="${a.ngr >= 0 ? "pos" : "neg"}">${M(a.ngr)}</span>`, `<b>${M(a.commission)}</b>`,
          `<button class="btn sm btn-outline" data-af="${a.id}" data-on="${a.active ? 0 : 1}">${a.active ? "Desativar" : "Ativar"}</button>`]), "Nenhum afiliado cadastrado.");
      RS.$("#a-new").onclick = async () => {
        const f = await ask("Novo afiliado", [{ name: "name", label: "Nome", required: true }, { name: "email", label: "E-mail", type: "email" },
          { name: "code", label: "Código (letras minúsculas, números, - ou _)", required: true },
          { name: "model", label: "Modelo", options: Object.entries(MOD) }, { name: "cpa_value", label: "CPA por FTD (R$)", type: "number", value: "0" },
          { name: "cpa_min_deposit", label: "Depósito mínimo do FTD (R$)", type: "number", value: "20" }, { name: "revshare_pct", label: "Revenue share (%)", type: "number", value: "0" }], "Cadastrar");
        if (f && await act("admin_save_affiliate", { p: f }, "Afiliado cadastrado")) aff();
      };
    }
    async function ref() {
      const rows = await RS.rpc("admin_referrals").catch((e) => { RS.toast(e.message, "error"); return []; });
      body().innerHTML = `<p class="muted" style="margin-bottom:8px">O valor, o depósito mínimo e o rollover da indicação ficam em Configurações.</p>` +
        table(["Quem indicou", "Convidados", "Com 1º depósito", "Bônus recebido"], rows.map((r) => [`<a href="#" data-open-user="${r.id}" style="color:var(--primary)">${esc(r.email || "")}</a>`,
          r.invited, r.qualified, M(r.earned)]), "Nenhuma indicação ainda.");
    }
    // banners do Início
    const THEMES = [["orange", "Laranja"], ["navy", "Azul-marinho"], ["green", "Verde"], ["purple", "Roxo"], ["dark", "Escuro"]];
    const ICONS = [["ball", "Bola"], ["live", "Ao vivo"], ["star", "Estrela"], ["wallet", "Carteira"], ["gift", "Presente"], ["dice", "Dado"], ["chip", "Ficha"], ["phone", "Celular"]];
    const LINKS = [["view:all", "Jogos (Início)"], ["view:live", "Ao vivo"], ["view:today", "Jogos de hoje"], ["#casino", "Cassino"], ["deposit", "Abrir depósito"], ["#history", "Minhas apostas"], ["/app/realsports.apk", "Baixar app"]];
    const local = (d) => (d ? new Date(new Date(d).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : "");
    async function banForm(b = {}) {
      const opt = (list, v) => list.map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("");
      const custom = b.link && !LINKS.some(([k]) => k === b.link);
      const m = RS.modal(`<h3>${b.id ? "Editar banner" : "Novo banner"}</h3><form id="bn-f">
        <label>Título<input class="input" name="title" maxlength="80" required value="${esc(b.title || "")}"></label>
        <label>Texto<textarea class="input" name="subtitle" maxlength="160" rows="2">${esc(b.subtitle || "")}</textarea></label>
        <label>Texto do botão<input class="input" name="cta" maxlength="30" value="${esc(b.cta || "")}" placeholder="Ex.: Apostar agora"></label>
        <label>Ao tocar, abrir<select class="input" name="linksel">${opt(LINKS, custom ? "" : b.link || "view:all")}<option value="" ${custom ? "selected" : ""}>Outro link…</option></select></label>
        <label id="bn-custom" style="display:${custom ? "block" : "none"}">Link<input class="input" name="linkc" maxlength="300" value="${esc(custom ? b.link : "")}" placeholder="https://… ou #casino"></label>
        <label>Cor<select class="input" name="theme">${opt(THEMES, b.theme || "orange")}</select></label>
        <label>Desenho (sem imagem)<select class="input" name="icon">${opt(ICONS, b.icon || "ball")}</select></label>
        <label>Imagem própria (opcional, JPG/PNG/WebP até 3 MB, ideal 1200×400)<input class="input" type="file" name="file" accept="image/jpeg,image/png,image/webp"></label>
        ${b.image_url ? `<label class="check"><input type="checkbox" name="noimg"> Remover a imagem atual</label>` : ""}
        <label>Começa em (opcional)<input class="input" type="datetime-local" name="starts_at" value="${local(b.starts_at)}"></label>
        <label>Termina em (opcional)<input class="input" type="datetime-local" name="ends_at" value="${local(b.ends_at)}"></label>
        <button class="btn btn-primary w-full">Salvar banner</button></form>`);
      const f = RS.$("#bn-f", m);
      f.linksel.onchange = () => (RS.$("#bn-custom", m).style.display = f.linksel.value ? "none" : "block");
      f.onsubmit = async (e) => {
        e.preventDefault();
        const btn = f.querySelector("button"); btn.disabled = true;
        try {
          let image_url = f.noimg?.checked ? "" : b.image_url || "";
          const file = f.file.files[0];
          if (file) {
            if (file.size > 3 * 1024 * 1024) throw new Error("Imagem maior que 3 MB");
            const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${file.type.split("/")[1]}`;
            const { error } = await sb.storage.from("banners").upload(path, file, { contentType: file.type });
            if (error) throw error;
            image_url = sb.storage.from("banners").getPublicUrl(path).data.publicUrl;
          }
          const iso = (v) => (v ? new Date(v).toISOString() : "");
          const p = { id: b.id || "", title: f.title.value.trim(), subtitle: f.subtitle.value.trim(), cta: f.cta.value.trim(),
            link: f.linksel.value || f.linkc.value.trim(), theme: f.theme.value, icon: f.icon.value, image_url,
            starts_at: iso(f.starts_at.value), ends_at: iso(f.ends_at.value) };
          await RS.rpc("admin_save_banner", { p });
          RS.toast("Banner salvo", "ok"); m.remove(); ban();
        } catch (err) { RS.toast(err.message, "error"); btn.disabled = false; }
      };
    }
    async function ban() {
      const { data } = await sb.from("banners").select("*").order("sort").order("id");
      const list = data || [];
      const live = (b) => b.active && (!b.starts_at || new Date(b.starts_at) <= new Date()) && (!b.ends_at || new Date(b.ends_at) > new Date());
      body().innerHTML = (can("bonus.manage") ? `<div class="filters"><button class="btn btn-primary" id="bn-new">Novo banner</button>
          <small class="muted">Os banners aparecem em carrossel no topo do Início, na ordem abaixo.</small></div>` : "") +
        table(["Ordem", "Prévia", "Abre", "Período", "Status", ""], list.map((b, i) => [
          i + 1, `<div class="pb pb-${esc(b.theme)} pb-mini"${b.image_url ? ` style="background-image:url('${esc(b.image_url)}');background-size:cover"` : ""}><div class="pb-txt"><b>${esc(b.title)}</b><span>${esc(b.subtitle || "")}</span></div></div>`,
          esc((LINKS.find(([k]) => k === b.link) || [, b.link || "-"])[1]),
          b.starts_at || b.ends_at ? `${b.starts_at ? RS.date(b.starts_at) : "agora"} → ${b.ends_at ? RS.date(b.ends_at) : "sem fim"}` : "Sempre",
          live(b) ? `<span class="badge b-done">No ar</span>` : b.active ? `<span class="badge b-pending">Agendado/expirado</span>` : `<span class="badge b-canceled">Pausado</span>`,
          can("bonus.manage") ? `<button class="btn sm btn-outline" data-bup="${i}" ${i ? "" : "disabled"}>↑</button><button class="btn sm btn-outline" data-bdown="${i}" ${i < list.length - 1 ? "" : "disabled"}>↓</button>
            <button class="btn sm" data-bed="${b.id}">Editar</button><button class="btn sm btn-outline" data-bon="${b.id}" data-v="${b.active ? 0 : 1}">${b.active ? "Pausar" : "Ativar"}</button>
            <button class="btn sm danger" data-bdel="${b.id}">Excluir</button>` : ""]), "Nenhum banner ainda.");
      RS.$("#bn-new")?.addEventListener("click", () => banForm());
      body().onclick = async (e) => {
        const t = e.target.closest("button"); if (!t) return;
        const swap = async (i, j) => {
          await act("admin_save_banner", { p: { id: list[i].id, sort: j + 1 } });
          await act("admin_save_banner", { p: { id: list[j].id, sort: i + 1 } });
          ban();
        };
        if (t.dataset.bup) { const i = +t.dataset.bup; await swap(i, i - 1); }
        if (t.dataset.bdown) { const i = +t.dataset.bdown; await swap(i, i + 1); }
        if (t.dataset.bed) banForm(list.find((b) => b.id === +t.dataset.bed));
        if (t.dataset.bon && await act("admin_save_banner", { p: { id: +t.dataset.bon, active: t.dataset.v === "1" } }, "Banner atualizado")) ban();
        if (t.dataset.bdel && confirm("Excluir este banner?") && await act("admin_delete_banner", { p_id: +t.dataset.bdel }, "Banner excluído")) ban();
      };
    }
    const load = () => ({ camp, ub, aff, ref, ban })[view]?.() ?? (body().innerHTML = `<p class="empty">Sem acesso.</p>`);
    RS.$("#b-tabs").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; view = b.dataset.v; RS.$$("#b-tabs .chip").forEach((x) => x.classList.toggle("active", x === b)); load(); };
    body().onclick = async (e) => {
      const t = e.target.closest("[data-tg]"), cb = e.target.closest("[data-cb]"), bx = e.target.closest("[data-bx]"), af = e.target.closest("[data-af]");
      if (t && await act("admin_save_campaign", { p: { id: t.dataset.tg, active: t.dataset.on === "1" } }, "Campanha atualizada")) camp();
      if (af && await act("admin_save_affiliate", { p: { id: af.dataset.af, active: af.dataset.on === "1" } }, "Afiliado atualizado")) aff();
      if (bx) {
        const f = await ask("Cancelar bônus", [{ name: "reason", label: "Motivo (o valor do bônus é retirado do saldo)", type: "textarea", required: true }], "Cancelar bônus");
        if (f && await act("admin_cancel_bonus", { p_id: +bx.dataset.bx, p_reason: f.reason }, "Bônus cancelado")) ub();
      }
      if (cb) {
        const d = new Date(); d.setHours(0, 0, 0, 0); const from = new Date(d); from.setDate(from.getDate() - 7);
        const f = await ask("Pagar cashback", [{ name: "from", label: "De", type: "date", value: from.toISOString().slice(0, 10) }, { name: "to", label: "Até (exclusivo)", type: "date", value: d.toISOString().slice(0, 10) }], "Calcular e pagar");
        if (!f) return;
        const r = await act("admin_run_cashback", { p_campaign: +cb.dataset.cb, p_from: new Date(f.from + "T00:00:00").toISOString(), p_to: new Date(f.to + "T00:00:00").toISOString() });
        if (r) { RS.toast(`Cashback pago a ${r.players} jogador(es): ${M(r.total)}`, "ok"); camp(); }
      }
    };
    await load();
  }


  // ---------- CASSINO: PROVEDORES, JOGOS, RTP E MONITOR ----------
  async function casino() {
    const { can, act, ask, table, head } = A();
    const manage = can("casino.manage");
    const pct = (v) => (v == null ? "-" : `${(+v).toFixed(2)}%`);
    main().innerHTML = head("Cassino") + `<div class="tabs-sm" id="cs-tabs"><button class="chip active" data-v="mon">Monitor</button><button class="chip" data-v="cfg">Jogos e provedores</button></div><div id="cs-body"></div>`;
    let view = "mon", hours = 24;
    const body = () => RS.$("#cs-body");
    async function mon() {
      const d = await RS.rpc("admin_casino_stats", { p_hours: hours }).catch((e) => { RS.toast(e.message, "error"); return null; });
      if (!d) return;
      const tot = d.games.reduce((a, g) => ({ h: a.h + +g.handle, p: a.p + +g.paid, r: a.r + +g.rounds }), { h: 0, p: 0, r: 0 });
      body().innerHTML = `<div class="filters"><select class="input" id="cs-h" style="max-width:160px">${[[1, "Última hora"], [24, "Últimas 24 h"], [168, "Últimos 7 dias"], [720, "Últimos 30 dias"]].map(([v, t]) => `<option value="${v}" ${v === hours ? "selected" : ""}>${t}</option>`).join("")}</select>
          <button class="btn btn-outline" id="cs-r">Atualizar</button><small class="muted">Rodadas ${tot.r} · Apostado ${M(tot.h)} · Pago ${M(tot.p)} · GGR <b>${M(tot.h - tot.p)}</b> · RTP real ${tot.h ? pct((100 * tot.p) / tot.h) : "-"}</small></div>` +
        table(["Jogo", "Provedor", "Status", "RTP config.", "RTP real", "Rodadas", "Jogadores", "Apostado", "Pago", "GGR", "Em andamento"], d.games.map((g) => [esc(g.name), esc(g.provider),
          g.active ? `<span class="badge b-done">Ligado</span>` : `<span class="badge b-canceled">Desligado</span>`, pct(g.rtp_config),
          g.rtp_real == null ? "-" : `<span class="${+g.rtp_real > +g.rtp_config + 5 ? "neg" : ""}">${pct(g.rtp_real)}</span>`, g.rounds, g.players, M(g.handle), M(g.paid),
          `<span class="${g.ggr >= 0 ? "pos" : "neg"}">${M(g.ggr)}</span>`, g.open_rounds]), "Sem jogos.") +
        `<h3 style="margin:16px 0 8px">Maiores prêmios do período</h3>` +
        table(["Quando", "Jogador", "Jogo", "Aposta", "Multiplicador", "Prêmio"], d.big_wins.map((w) => [RS.date(w.created_at),
          `<a href="#" data-open-user="${w.user_id}" style="color:var(--primary)">${esc(w.email || "")}</a>`, w.game === "mines" ? "Mines" : w.game === "dice" ? "Dados" : w.game === "leao" ? "Leão da Sorte" : esc(w.game),
          M(w.stake), `${(+w.multiplier).toFixed(2)}x`, `<b>${M(w.payout)}</b>`]), "Nenhum prêmio no período.");
      RS.$("#cs-h").onchange = (e) => { hours = +e.target.value; mon(); };
      RS.$("#cs-r").onclick = mon;
    }
    async function cfg() {
      const [{ data: provs }, { data: games }, { data: feat }] = await Promise.all([sb.from("casino_providers").select("*").order("name"), sb.from("casino_catalog").select("*").is("pf_code", null).order("sort"),
        sb.from("casino_catalog").select("id,name,provider,image,featured").not("featured", "is", null).order("featured")]);
      const pname = Object.fromEntries((provs || []).map((p) => [p.id, p.name]));
      const toggle = (kind, id, on) => manage ? `<button class="btn sm btn-outline" data-${kind}="${id}" data-on="${on ? 0 : 1}">${on ? "Desligar" : "Ligar"}</button>` : "";
      const featHtml = `<h3 style="margin:8px 0">Jogos em destaque</h3><p class="muted small">Aparecem na faixa "Em destaque" do cassino, nesta ordem. Sem nenhum, a faixa mostra os mais populares.</p>` +
        table(["#", "Jogo", "Provedor", ""], (feat || []).map((g, i) => [i + 1,
          `${g.image ? `<img src="${esc(g.image)}" alt="" style="width:32px;height:32px;border-radius:6px;object-fit:cover;vertical-align:middle;margin-right:6px">` : ""}${esc(g.name)}`,
          esc(pname[g.provider] || g.provider),
          manage ? `<button class="btn sm btn-outline" data-fmv="${i}" data-d="-1" ${i ? "" : "disabled"}>↑</button> <button class="btn sm btn-outline" data-fmv="${i}" data-d="1" ${i < feat.length - 1 ? "" : "disabled"}>↓</button> <button class="btn sm" data-fdel="${esc(g.id)}">Tirar</button>` : ""]), "Nenhum jogo em destaque.") +
        (manage ? `<div class="pf-bar" style="margin-top:8px"><input class="input" id="ft-q" type="search" placeholder="Buscar jogo para destacar (ex.: Fortune Tiger)"></div><div id="ft-res"></div>` : "");
      body().innerHTML = `<p class="muted" style="margin-bottom:8px">O RTP do jogo tem prioridade sobre o do provedor, que tem prioridade sobre o RTP global (Configurações → casino_rtp_global). Em branco = herda. Partidas de Mines em andamento mantêm o RTP do início. Para desligar o cassino inteiro use Configurações → casino_enabled.</p>
        ${manage ? `<p style="margin-bottom:8px"><button class="btn sm btn-primary" id="pf-sync">Importar/atualizar jogos da PlayFiver</button> <span class="muted" id="pf-msg"></span></p>` : ""}
        <p class="muted small">Jogos da PlayFiver: ligue/desligue pelo provedor (pf-…). O RTP deles é definido no painel da PlayFiver.</p>` + featHtml + `
        <h3 style="margin:8px 0">Provedores</h3>` +
        table(["Provedor", "Tipo", "Status", "RTP", ""], (provs || []).map((p) => [esc(p.name), p.kind === "interno" ? "Jogos próprios" : "Agregador",
          p.active ? `<span class="badge b-done">Ligado</span>` : `<span class="badge b-canceled">Desligado</span>`, p.rtp == null ? "herda global" : pct(p.rtp),
          toggle("pv", p.id, p.active) + (manage ? `<button class="btn sm" data-prtp="${p.id}" data-v="${p.rtp ?? ""}">RTP</button>` : "")]), "Nenhum provedor.") +
        `<h3 style="margin:16px 0 8px">Jogos</h3>` +
        table(["Jogo", "Provedor", "Categoria", "Status", "RTP", "Aposta mín.", "Aposta máx.", ""], (games || []).map((g) => [esc(g.name), esc(pname[g.provider] || g.provider), esc(g.category),
          g.active ? `<span class="badge b-done">Ligado</span>` : `<span class="badge b-canceled">Desligado</span>`, g.rtp == null ? "herda" : pct(g.rtp), M(g.min_stake), M(g.max_stake),
          toggle("gm", g.id, g.active) + (manage ? `<button class="btn sm" data-gedit="${g.id}">Editar</button>` : "")]), "Nenhum jogo.");
      const sync = RS.$("#pf-sync");
      if (sync) sync.onclick = async () => {
        sync.disabled = true; RS.$("#pf-msg").textContent = "Importando…";
        const { data, error } = await sb.functions.invoke("playfiver", { body: { action: "sync" } });
        const err = error ? (await error.context?.json?.().catch(() => null))?.error || error.message : null;
        RS.$("#pf-msg").textContent = err ? err : `${data.games} jogos de ${data.providers} provedores (${data.new} novos).`;
        sync.disabled = false; if (!err) RS.toast("Jogos importados", "ok");
      };
      const fq = RS.$("#ft-q");
      let ft;
      if (fq) fq.oninput = () => { clearTimeout(ft); ft = setTimeout(async () => {
        const t = fq.value.trim().replace(/[%_]/g, "");
        if (t.length < 2) { RS.$("#ft-res").innerHTML = ""; return; }
        const { data } = await sb.from("casino_catalog").select("id,name,provider").ilike("name", `%${t}%`).eq("active", true).is("featured", null).order("sort").limit(12);
        RS.$("#ft-res").innerHTML = table(["Jogo", "Provedor", ""], (data || []).map((g) => [esc(g.name), esc(pname[g.provider] || g.provider),
          `<button class="btn sm btn-primary" data-fadd="${esc(g.id)}">Destacar</button>`]), "Nenhum jogo encontrado.");
      }, 300); };
      body().onclick = async (e) => {
        const fa = e.target.closest("[data-fadd]"), fd = e.target.closest("[data-fdel]"), fm = e.target.closest("[data-fmv]");
        if (fa) { if (await act("admin_casino_feature", { p_id: fa.dataset.fadd, p_featured: (feat?.at(-1)?.featured || 0) + 1 }, "Jogo destacado")) cfg(); return; }
        if (fd) { if (await act("admin_casino_feature", { p_id: fd.dataset.fdel, p_featured: null }, "Destaque removido")) cfg(); return; }
        if (fm) {
          const i = +fm.dataset.fmv, j = i + +fm.dataset.d, list = [...feat];
          [list[i], list[j]] = [list[j], list[i]];
          const res = await Promise.all(list.map((g, k) => (g.featured === k + 1 ? null : sb.rpc("admin_casino_feature", { p_id: g.id, p_featured: k + 1 }))));
          const er = res.find((x) => x?.error);
          if (er) RS.toast(er.error.message, "error");
          cfg(); return;
        }
        const pv = e.target.closest("[data-pv]"), gm = e.target.closest("[data-gm]"), pr = e.target.closest("[data-prtp]"), ge = e.target.closest("[data-gedit]");
        if (pv) { const p = provs.find((x) => x.id === pv.dataset.pv); if (await act("admin_casino_provider", { p_id: p.id, p_active: pv.dataset.on === "1", p_rtp: p.rtp }, "Provedor atualizado")) cfg(); }
        if (gm) { const g = games.find((x) => x.id === gm.dataset.gm); if (await act("admin_casino_game", { p_id: g.id, p_active: gm.dataset.on === "1", p_rtp: g.rtp, p_min: null, p_max: null }, "Jogo atualizado")) cfg(); }
        if (pr) {
          const p = provs.find((x) => x.id === pr.dataset.prtp);
          const f = await ask(`RTP — ${p.name}`, [{ name: "rtp", label: "RTP (%) entre 80 e 99,5 — em branco herda o global", type: "number", value: p.rtp ?? "" }], "Salvar");
          if (f && await act("admin_casino_provider", { p_id: p.id, p_active: null, p_rtp: f.rtp === "" ? null : +f.rtp }, "RTP atualizado")) cfg();
        }
        if (ge) {
          const g = games.find((x) => x.id === ge.dataset.gedit);
          const f = await ask(`Editar ${g.name}`, [{ name: "rtp", label: "RTP (%) entre 80 e 99,5 — em branco herda o provedor", type: "number", value: g.rtp ?? "" },
            { name: "min", label: "Aposta mínima (R$)", type: "number", value: g.min_stake }, { name: "max", label: "Aposta máxima (R$)", type: "number", value: g.max_stake }], "Salvar");
          if (f && await act("admin_casino_game", { p_id: g.id, p_active: null, p_rtp: f.rtp === "" ? null : +f.rtp, p_min: +f.min, p_max: +f.max }, "Jogo atualizado")) cfg();
        }
      };
    }
    RS.$("#cs-tabs").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; view = b.dataset.v; RS.$$("#cs-tabs .chip").forEach((x) => x.classList.toggle("active", x === b)); body().onclick = null; view === "mon" ? mon() : cfg(); };
    await mon();
  }


  // ---------- WHATSAPP: clientes que cadastraram o celular ----------
  const WA_MSG = "Oi, {nome}! Aqui é a Real Sports.\n\nVocê ganhou uma *freebet de R$ 5*, válida por 7 dias. Ela já está na sua conta, em Minha conta › Bônus ou direto no bilhete (odd mínima 1,50; o lucro vai para o saldo, sem rollover).\n\nEntre também no nosso grupo de clientes: https://chat.whatsapp.com/FFYhCKoOJAvCrsWQIyOcnf\n\nrealsports.online";
  async function whatsapp() {
    const { table, head } = A();
    const fone = (p) => `(${p.slice(2, 4)}) ${p.slice(4, 9)}-${p.slice(9)}`;
    main().innerHTML = head("WhatsApp", `<button class="btn btn-outline" id="wa-copy">Copiar números</button>`) + `
      <div class="filters panel">
        <input class="input" id="wa-q" placeholder="Nome, e-mail ou número" style="min-width:220px">
        <select class="input" id="wa-f"><option value="">Todos</option><option value="pend">Ainda não receberam a mensagem</option><option value="dep">Já depositaram</option><option value="nodep">Nunca depositaram</option><option value="idle">Sem apostar há 7 dias</option></select>
      </div>
      <div class="panel" style="margin-bottom:10px"><label class="small muted">Mensagem pronta ({nome} vira o primeiro nome do cliente). O botão Enviar abre a conversa no seu WhatsApp com o texto e libera a freebet de R$ 5 (uma vez por cliente); mande no máximo uns 30 por hora para o número não ser bloqueado.</label>
        <textarea class="input" id="wa-msg" rows="6" style="width:100%;margin-top:6px"></textarea></div>
      <div id="wa-list"><p class="muted">Carregando…</p></div>`;
    const msgKey = "rs-wa-msg";
    RS.$("#wa-msg").value = (localStorage.getItem(msgKey) || WA_MSG).replace(/https:\/\/chat\.whatsapp\.com\/\w+/g, RS.GROUP_URL);
    RS.$("#wa-msg").oninput = (e) => localStorage.setItem(msgKey, e.target.value);
    const all = await RS.rpc("admin_whatsapp_users").catch((e) => { RS.toast(e.message, "error"); return []; });
    let shown = all;
    const draw = () => {
      const q = RS.$("#wa-q").value.trim().toLowerCase(), qd = q.replace(/\D/g, ""), f = RS.$("#wa-f").value, week = Date.now() - 7 * 864e5;
      shown = all.filter((u) => (!q || (u.full_name || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q) || (qd && u.phone.includes(qd)))
        && (!f || (f === "pend" ? !u.contacted_at && !u.no_wa : f === "dep" ? u.deposits > 0 : f === "nodep" ? !(u.deposits > 0) : !u.last_bet || new Date(u.last_bet) < week)));
      RS.$("#wa-list").innerHTML = `<p class="muted small" style="margin-bottom:6px">${shown.length} de ${all.length} cliente(s) com WhatsApp</p>` + table(
        ["Cliente", "WhatsApp", "Mensagem", "Depósitos", "Último depósito", "Última aposta", "Saldo"], shown.map((u) => [
          `<a href="#" data-open-user="${u.id}" style="color:var(--primary)"><b>${esc(u.full_name || u.email)}</b></a><br><small>${esc(u.email)}</small>${u.blocked ? ' <span class="badge b-lost">bloqueado</span>' : ""}`,
          `<a href="https://wa.me/${u.phone}" target="_blank" rel="noopener" style="color:var(--primary)">${fone(u.phone)}</a>`,
          u.no_wa ? '<span class="badge b-lost">sem WhatsApp</span>' : `<button class="btn btn-sm ${u.contacted_at ? "btn-outline" : "btn-primary"}" data-wa-send="${u.id}">${u.contacted_at ? "Enviar de novo" : "Enviar"}</button>${u.contacted_at ? `<br><small class="muted">enviado ${RS.date(u.contacted_at)}</small>` : ""}`,
          M(u.deposits), u.last_deposit ? RS.date(u.last_deposit) : "-", u.last_bet ? RS.date(u.last_bet) : "-", M(u.balance) + (u.freebet > 0 ? `<br><small class="muted">freebet ${M(u.freebet)}</small>` : "")]), "Nenhum cliente com WhatsApp.");
    };
    RS.$("#wa-list").onclick = (e) => {
      const b = e.target.closest("[data-wa-send]");
      if (!b) return;
      const u = all.find((x) => x.id === b.dataset.waSend);
      const nome = (u.full_name || "").trim().split(/\s+/)[0].toLowerCase().replace(/^./, (c) => c.toUpperCase()) || "tudo bem";
      window.open(`https://wa.me/${u.phone}?text=${encodeURIComponent(RS.$("#wa-msg").value.replaceAll("{nome}", nome))}`, "_blank", "noopener");
      RS.rpc("admin_whatsapp_mark", { p_user: u.id }).then((r) => {
        u.contacted_at = new Date().toISOString();
        if (r?.granted) { u.freebet = (Number(u.freebet) || 0) + 5; RS.toast(`Freebet de R$ 5 liberada para ${nome}`, "ok"); }
        draw();
      }, (err) => RS.toast(err.message, "error"));
    };
    let t;
    RS.$("#wa-q").oninput = () => { clearTimeout(t); t = setTimeout(draw, 250); };
    RS.$("#wa-f").onchange = draw;
    RS.$("#wa-copy").onclick = () => navigator.clipboard.writeText(shown.map((u) => "+" + u.phone).join("\n"))
      .then(() => RS.toast(`${shown.length} número(s) copiado(s)`, "ok"), () => RS.toast("Não deu para copiar", "error"));
    draw();
  }

  window.RSmods = Object.assign(window.RSmods || {}, { users, whatsapp, finance, sports, risk, bonus, casino, loaded: true });
  if (window.RSadmin?.ready) window.RSadmin.ready();
})();
