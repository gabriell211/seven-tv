(() => {
  "use strict";

  const panel = document.getElementById("roku-link");
  const button = document.getElementById("roku-connect");
  const message = document.getElementById("roku-message");
  const code = document.getElementById("roku-code");
  const countdown = document.getElementById("roku-countdown");
  const options = { credentials: "same-origin", cache: "no-store", redirect: "error" };
  let timer;
  let pending;

  function reset(text = "") {
    clearInterval(timer);
    code.textContent = "";
    code.hidden = true;
    countdown.textContent = "";
    countdown.hidden = true;
    message.textContent = text;
    message.hidden = !text;
    button.textContent = "Conectar Roku";
  }

  function showCode(value, deadline) {
    function tick() {
      const remaining = Math.ceil((deadline - Date.now()) / 1000);
      if (remaining <= 0) {
        reset("O código expirou. Gere outro para conectar sua Roku.");
        return;
      }
      const seconds = String(remaining % 60).padStart(2, "0");
      countdown.textContent = `Expira em ${Math.floor(remaining / 60)}:${seconds}`;
    }

    message.textContent = "Digite este código de uso único no Seven TV da sua Roku. Não compartilhe.";
    code.textContent = `${value.slice(0, 5)} ${value.slice(5)}`;
    code.hidden = false;
    countdown.hidden = false;
    button.textContent = "Gerar outro código";
    timer = setInterval(tick, 1000);
    tick();
  }

  async function connect() {
    if (panel.hidden || pending) return;
    const controller = new AbortController();
    pending = controller;
    const started = Date.now();
    const timeout = setTimeout(() => controller.abort(), 15000);
    button.disabled = true;
    reset("Gerando código…");
    try {
      const response = await fetch("/api/provider/roku/code", {
        ...options,
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Seven-TV-Login": "1" },
        body: "{}",
        signal: controller.signal,
      });
      if (pending !== controller) return;
      if (response.status === 401) return reset("Sua sessão expirou. Entre novamente no site.");
      if (response.status === 429) return reset("Muitas tentativas. Aguarde antes de gerar outro código.");
      if (response.status === 503) return reset("Conexão com a Roku indisponível. Tente mais tarde.");
      if (response.status !== 200) throw new Error();
      const { code: value, expiresIn } = await response.json();
      if (pending !== controller) return;
      if (typeof value !== "string" || !/^\d{10}$/.test(value) ||
          !Number.isSafeInteger(expiresIn) || expiresIn < 1 || expiresIn > 180) {
        throw new Error();
      }
      showCode(value, started + expiresIn * 1000);
    } catch {
      if (pending === controller) reset("Não foi possível gerar o código. Tente novamente.");
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {
        pending = null;
        button.disabled = false;
      }
    }
  }

  function clear() {
    if (pending) pending.abort();
    pending = null;
    button.disabled = false;
    reset();
  }

  button.addEventListener("click", connect);
  document.getElementById("logout").addEventListener("click", clear);
  document.getElementById("settings-logout").addEventListener("click", clear);
  window.addEventListener("pagehide", clear);
  fetch("/api/auth/readiness", options)
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      panel.hidden = !data || data.providerRokuLink !== true;
    })
    .catch(() => {
      panel.hidden = true;
    });
})();
