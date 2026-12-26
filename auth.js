// =====================================================
//  auth.js — login, cadastro e recuperação de senha (login.html)
// =====================================================
(async () => {
  if (await RS.user()) { location.href = "index.html"; return; }

  const form = RS.$("#auth-form");
  const title = RS.$("#auth-title");
  const submit = RS.$("#auth-submit");
  const ageRow = RS.$("#row-age");
  let mode = "login";

  function setMode(m) {
    mode = m;
    RS.$$(".auth-switch button").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
    ["#row-fullname", "#row-cpf", "#row-phone"].forEach((r) => RS.$(r).classList.toggle("hidden", m !== "signup"));
    ageRow.classList.toggle("hidden", m !== "signup");
    RS.$("#row-password").classList.toggle("hidden", m === "reset");
    title.textContent = { login: "Entrar na sua conta", signup: "Criar conta", reset: "Recuperar senha" }[m];
    submit.textContent = { login: "Entrar", signup: "Cadastrar", reset: "Enviar link" }[m];
    const have = m === "signup" ? `Já tem uma conta? <a href="#" data-go="login">Faça login aqui</a>` : `Ainda não tem conta? <a href="#" data-go="signup">Cadastre-se</a>`;
    RS.$$("#auth-have, #auth-have-d").forEach((el) => { el.innerHTML = have; });
  }
  RS.$$(".auth-switch button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  RS.$$("#auth-have, #auth-have-d").forEach((el) => el.addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); if (g) { e.preventDefault(); setMode(g.dataset.go); } }));
    RS.$("#forgot").addEventListener("click", (e) => { e.preventDefault(); setMode("reset"); });

  form.cpf.addEventListener("input", () => (form.cpf.value = RS.cpfMask(form.cpf.value)));
  form.phone.addEventListener("input", () => (form.phone.value = RS.phoneMask(form.phone.value)));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    const password = form.password.value;
    submit.disabled = true;
    try {
      if (mode === "login") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        location.href = "index.html";
      } else if (mode === "signup") {
        if (!form.age.checked) throw new Error("Você precisa ter 18 anos ou mais");
        if (password.length < 8) throw new Error("A senha precisa de pelo menos 8 caracteres");
        const fullName = form.full_name.value.trim().replace(/\s+/g, " ");
        if (!/\S+\s+\S+/.test(fullName)) throw new Error("Informe seu nome completo");
        const cpf = RS.cpf(form.cpf.value);
        if (!cpf) throw new Error("CPF inválido");
        const phone = RS.phone(form.phone.value);
        if (!phone) throw new Error("Celular inválido. Use DDD + número, ex.: (64) 99999-9999");
        if (!(await RS.rpc("cpf_available", { p_cpf: cpf }))) throw new Error("Este CPF já tem conta. Faça login.");
        const { data, error } = await sb.auth.signUp({
          email, password,
          options: { data: { full_name: fullName, cpf, phone, username: fullName.split(" ")[0], ref: localStorage.getItem("rs-ref") || undefined, aff: localStorage.getItem("rs-aff") || undefined }, emailRedirectTo: location.origin + "/index.html" },
        });
        if (error) throw error;
        if (data.session) location.href = "index.html";
        else RS.toast("Conta criada! Faça login para entrar.", "ok");
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/login.html" });
        if (error) throw error;
        RS.toast("Enviamos um link para seu email.", "ok");
      }
    } catch (err) {
      const m = RS.err(err);
      const pt = {
        "Invalid login credentials": "Email ou senha incorretos",
        "User already registered": "Este email já tem conta. Faça login.",
        "email rate limit exceeded": "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
        "Unable to validate email address: invalid format": "Email inválido",
        "Database error saving new user": "Não foi possível criar a conta. Confira o CPF e o nome completo.",
      };
      RS.toast(pt[m] || (/rate limit|security purposes/i.test(m) ? pt["email rate limit exceeded"] : m), "error");
    } finally {
      submit.disabled = false;
    }
  });

  // chegou pelo link de "recuperar senha"
  sb.auth.onAuthStateChange(async (event) => {
    if (event === "PASSWORD_RECOVERY") {
      const nova = prompt("Digite sua nova senha (mínimo 8 caracteres):");
      if (nova && nova.length >= 8) {
        const { error } = await sb.auth.updateUser({ password: nova });
        RS.toast(error ? RS.err(error) : "Senha alterada!", error ? "error" : "ok");
        if (!error) location.href = "index.html";
      }
    }
  });

  setMode(/cadastro|signup/.test(location.search + location.hash) ? "signup" : "login");
})();
