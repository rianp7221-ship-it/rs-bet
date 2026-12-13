// =====================================================
//  admin-pool.js — Admin → Bolão: escolhe o jogo e o valor; o site apura sozinho no fim do jogo
// =====================================================
(() => {
  const esc = RS.esc, M = RS.money, main = () => RS.$("#adm-main");
  const ST = { open: ["Aberto", "b-pending"], settled: ["Apurado", "b-done"], canceled: ["Cancelado", "b-canceled"] };
  const when = (d) => new Date(d).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  async function pool() {
    const { can, act, ask, table, head } = window.RSadmin;
    const manage = can("sports.manage");
    main().innerHTML = head("Bolão") + (manage ? `<div class="panel" style="margin-bottom:12px">
        <p class="muted small" style="margin:0 0 8px">Escolha o jogo e o valor da entrada. O cliente chuta o placar exato; o prêmio é o arrecadado menos a parte da banca
          (Configurações → pool_house_pct) e é dividido entre quem acertar. Ninguém acertou: acumula para o próximo bolão do mesmo valor.
          Jogo cancelado: as entradas voltam para o saldo. Prêmio garantido: a banca completa até o valor se o arrecadado for menor; se ninguém acertar, só o arrecadado acumula.</p>
        <div class="filters" style="margin:0">
          <input class="input" id="pl-q" placeholder="Buscar time ou liga" style="min-width:200px">
          <select class="input" id="pl-match" style="min-width:280px;max-width:100%"><option value="">Carregando jogos…</option></select>
          <input class="input" id="pl-day" type="date" title="Jogos de outra data (busca na API, mesmo sem odds ainda)" style="max-width:160px">
          <select class="input" id="pl-entry"><option value="2">Entrada R$ 2</option><option value="5">Entrada R$ 5</option><option value="10">Entrada R$ 10</option><option value="20">Entrada R$ 20</option><option value="all" selected>R$ 2, R$ 5 e R$ 10</option><option value="all4">R$ 2, R$ 5, R$ 10 e R$ 20</option></select>
          <input class="input" id="pl-guar" type="number" min="0" step="1" placeholder="Prêmio garantido R$ (opcional)" style="max-width:220px">
          <button class="btn btn-primary" id="pl-new">Criar bolão</button>
        </div></div>` : "") + `<div id="pl-jack"></div><div id="pl-list"></div>`;

    let games = [];
    const fill = () => {
      const q = (RS.$("#pl-q")?.value || "").trim().toLowerCase();
      const rows = games.filter((g) => !q || `${g.home} ${g.away} ${g.league}`.toLowerCase().includes(q)).slice(0, 300);
      RS.$("#pl-match").innerHTML = rows.length ? rows.map((g) => `<option value="${g.id ?? "f" + g.fixture}">${when(g.starts_at)} · ${esc(g.home)} x ${esc(g.away)} · ${esc(g.league)}</option>`).join("")
        : `<option value="">Nenhum jogo encontrado</option>`;
    };
    if (manage) {
      const { data } = await sb.from("matches").select("id,home,away,league,starts_at").eq("status", "open")
        .gt("starts_at", new Date(Date.now() + 6 * 60e3).toISOString()).order("starts_at").limit(1000);
      const base = data || [];
      games = base;
      fill();
      RS.$("#pl-q").oninput = fill;
      RS.$("#pl-day").onchange = async () => {
        const d = RS.$("#pl-day").value;
        if (!d) { games = base; return fill(); }
        RS.$("#pl-match").innerHTML = `<option value="">Buscando jogos de ${d.split("-").reverse().join("/")}…</option>`;
        const { data: r, error } = await sb.functions.invoke("sync-odds", { body: { mode: "pool_find", date: d } });
        if (error || r?.error) { RS.toast(r?.error || error.message, "error"); games = base; return fill(); }
        games = r.jogos;
        fill();
      };
      RS.$("#pl-new").onclick = async () => {
        const sel = RS.$("#pl-match").value, v = RS.$("#pl-entry").value, g = games.find((x) => String(x.id ?? "f" + x.fixture) === sel);
        if (!g) return RS.toast("Escolha o jogo", "error");
        const vals = v === "all" ? [2, 5, 10] : v === "all4" ? [2, 5, 10, 20] : [+v], gu = +RS.$("#pl-guar").value || 0;
        if (!confirm(`Criar bolão ${vals.map((x) => M(x)).join(" e ")} para ${g.home} x ${g.away}${gu > 0 ? ` com ${M(gu)} garantidos em cada` : ""}?`)) return;
        let id = g.id;
        if (!id) {
          const { data: r, error } = await sb.functions.invoke("sync-odds", { body: { mode: "pool_add", fixture: g.fixture } });
          if (error || r?.error) return RS.toast(r?.error || error.message, "error");
          if (r.status !== "open") return RS.toast("Esse jogo já começou ou não está aberto", "error");
          id = r.id;
        }
        for (const e of vals) {
          const pid = await act("admin_pool_create", { p_match: id, p_entry: e }, `Bolão de ${M(e)} criado`);
          if (pid && gu > 0) await act("admin_pool_guarantee", { p_pool: pid, p_amount: gu });
        }
        load();
      };
    }

    async function load() {
      const r = await RS.rpc("admin_pools").catch((e) => { RS.toast(e.message, "error"); return []; });
      const jack = r.length && r[r.length - 1].jackpot ? r.pop().jackpot : {};
      const j = Object.entries(jack);
      RS.$("#pl-jack").innerHTML = j.length ? `<p class="small" style="margin:0 0 8px">Acumulado esperando o próximo bolão: ${j.map(([e, a]) => `<b>${M(a)}</b> (entrada ${M(e)})`).join(" · ")}</p>` : "";
      RS.$("#pl-list").innerHTML = table(["#", "Jogo", "Entrada", "Palpites", "Arrecadado", "Prêmio", "Banca", "Status", ""], r.map((p) => [
        p.id, `<b>${esc(p.home)} x ${esc(p.away)}</b><br><small>${esc(p.league || "")} · ${when(p.starts_at)}</small>`,
        M(p.entry), `${p.entries}<br><small>${p.players} cliente(s)</small>`, M(p.collected),
        `${M(p.prize)}${p.carry > 0 ? `<br><small>acumulado ${M(p.carry)}</small>` : ""}${p.guaranteed > 0 ? `<br><small>garantido ${M(p.guaranteed)}</small>` : ""}`, M(p.house),
        `<span class="badge ${ST[p.status][1]}">${ST[p.status][0]}</span>${p.status === "settled" ? `<br><small>${p.score_home} x ${p.score_away} · ${p.winners
          ? `${p.winners} acerto(s), ${M(p.prize_each)} cada` : "ninguém acertou (acumulou)"}</small>` : ""}`,
        `<button class="btn sm btn-outline" data-see="${p.id}">Palpites</button>` + (manage && p.status === "open" ? ` <button class="btn sm btn-outline" data-guar="${p.id}">Garantido</button> <button class="btn sm" data-cancel="${p.id}">Cancelar</button>` : "")
          + (manage ? ` <button class="btn sm btn-outline" data-hide="${p.id}" data-v="${p.hidden ? 0 : 1}">${p.hidden ? "Voltar pro site" : "Tirar do site"}</button>` : "")
          + (p.hidden ? `<br><small class="muted">fora do site</small>` : "")]),
        "Nenhum bolão criado ainda.");
      RS.$("#pl-list").onclick = async (e) => {
        const see = e.target.closest("[data-see]"), cc = e.target.closest("[data-cancel]"), hd = e.target.closest("[data-hide]"), gd = e.target.closest("[data-guar]");
        if (gd) {
          const p = r.find((x) => x.id === +gd.dataset.guar);
          const f = await ask(`Prêmio garantido · ${esc(p.home)} x ${esc(p.away)} (${M(p.entry)})`, [{ name: "v", label: "A banca completa o prêmio até esse valor se o arrecadado for menor (0 = sem garantido)", type: "number", value: p.guaranteed || 0, required: true }], "Salvar");
          if (f && await act("admin_pool_guarantee", { p_pool: p.id, p_amount: +f.v }, "Prêmio garantido salvo")) load();
        }
        if (hd && await act("admin_pool_hide", { p_pool: +hd.dataset.hide, p_hidden: hd.dataset.v === "1" }, hd.dataset.v === "1" ? "Bolão tirado do site" : "Bolão de volta no site")) load();
        if (see) {
          const p = r.find((x) => x.id === +see.dataset.see), rows = await RS.rpc("admin_pool_entries", { p_pool: p.id }).catch(() => []);
          const cnt = {};
          rows.forEach((x) => { const k = `${x.h} x ${x.a}`; cnt[k] = (cnt[k] || 0) + 1; });
          const pm = RS.modal(`<h3>Palpites · ${esc(p.home)} x ${esc(p.away)} (${M(p.entry)})</h3>
            <p class="small">${Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<b>${k}</b>: ${n}`).join(" · ") || "Nenhum palpite ainda."}</p>
            ${table(["Cliente", "Palpite", "Prêmio", "Hora"], rows.map((x) => [`<a href="#" data-open-user="${x.user_id}">${esc(x.name)}</a><br><small>${esc(x.email || "")}</small>`,
              `<b>${x.h} x ${x.a}</b>`, x.prize > 0 ? M(x.prize) : "", RS.date(x.at)]), "Nenhum palpite ainda.")}`);
          pm.addEventListener("click", (ev) => { if (ev.target.closest("[data-open-user]")) pm.remove(); });
        }
        if (cc) {
          const f = await ask("Cancelar bolão e devolver as entradas", [{ name: "reason", label: "Motivo (o cliente vê no aviso)", required: true }], "Cancelar e devolver");
          if (f && await act("admin_pool_cancel", { p_pool: +cc.dataset.cancel, p_reason: f.reason }, "Bolão cancelado e entradas devolvidas")) load();
        }
      };
    }
    load();
  }

  window.RSmods = Object.assign(window.RSmods || {}, { pool });
})();
