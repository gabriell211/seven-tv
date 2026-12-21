(function () {
  'use strict';
  var qr = document.getElementById('subscribe-qr'),
    status = document.getElementById('qr-status'),
    form = document.getElementById('login'),
    submit = document.getElementById('login-submit'),
    loginStatus = document.getElementById('login-status'),
    sources = document.getElementById('provider-sources'),
    selectedSource,
    enabled = false,
    provider = false;
  function configureSources(choices) {
    selectedSource = Array.isArray(choices) && choices.length ? choices[0].id : undefined;
    sources.textContent = '';
    sources.hidden = !provider || !Array.isArray(choices) || !choices.length;
    if (sources.hidden) return;
    choices.forEach(function (choice) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = choice.label;
      button.setAttribute('aria-pressed', String(choice.id === selectedSource));
      button.onclick = function () {
        if (!enabled || submit.disabled || choice.id === selectedSource) return;
        selectedSource = choice.id;
        document.getElementById('password').value = '';
        for (var i = 0; i < sources.children.length; i++)
          sources.children[i].setAttribute('aria-pressed', String(sources.children[i] === button));
        loginStatus.textContent = 'Informe seu usuário e senha.';
        document.getElementById('username').focus();
      };
      sources.appendChild(button);
    });
  }
  function ready() {
    if (qr.naturalWidth > 0) {
      qr.hidden = false;
      status.textContent = 'Escaneie com seu celular para falar pelo WhatsApp e assinar o Seven TV.';
    }
  }
  qr.addEventListener('load', ready);
  if (qr.complete) ready();
  qr.addEventListener('error', function () {
    qr.hidden = true;
  });
  function showAccount(data) {
    loginStatus.textContent = data.streamingEnabled
      ? 'Conta conectada.'
      : 'Conta conectada. A liberação do conteúdo ainda não está disponível.';
    form.reset();
    fetch('/api/subscriptions/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (m) {
        if (m && m.eligible === true) {
          var a = document.createElement('a');
          a.href = 'profiles.html';
          a.textContent = 'Escolher perfil';
          loginStatus.textContent = 'Assinatura verificada. ';
          loginStatus.appendChild(a);
        } else if (m) {
          loginStatus.textContent = 'Conta conectada. Assinatura ainda não liberada.';
        }
      })
      .catch(function () {});
  }
  var grid = document.getElementById('access-grid'),
    connection = document.getElementById('connection'),
    retry = document.getElementById('retry'),
    session = window.SevenTVSession,
    checking = false,
    delay = 1000,
    timer;
  function request(path, body) {
    var opts = { credentials: 'same-origin', mode: 'same-origin', cache: 'no-store' };
    if (body) {
      opts.method = 'POST';
      opts.headers = { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' };
      opts.body = JSON.stringify(body);
    }
    return new Promise(function (resolve, reject) {
      var controller = window.AbortController ? new AbortController() : null;
      if (controller) opts.signal = controller.signal;
      var deadline = setTimeout(function () {
        if (controller) controller.abort();
        reject(Error('timeout'));
      }, 10000);
      fetch(path, opts).then(
        function (r) {
          clearTimeout(deadline);
          resolve(r);
        },
        function (e) {
          clearTimeout(deadline);
          reject(e);
        }
      );
    });
  }
  function showForm(message) {
    checking = false;
    connection.hidden = true;
    grid.hidden = false;
    form.action = provider ? '/api/provider/login' : '/api/auth/login';
    loginStatus.textContent = message || 'Informe seu usuário e senha.';
    enabled = true;
    submit.disabled = false;
    document.getElementById('username').focus();
  }
  function openTV() {
    // A browser that blocks cookies must not loop between the two pages.
    return request('/api/provider/me').then(function (r) {
      if (r.status === 401) {
        return (session ? session.clear() : Promise.resolve()).then(function () {
          showForm('Permita os cookies do Seven TV neste navegador para entrar.');
        });
      }
      if (!r.ok) throw Error('offline');
      location.replace('tv.html');
    });
  }
  function reconnect() {
    checking = false;
    retry.disabled = false;
    connection.hidden = false;
    document.getElementById('connection-status').textContent =
      'Não foi possível conectar ao Seven TV. Vamos tentar novamente.';
    retry.focus();
    clearTimeout(timer);
    timer = setTimeout(boot, delay);
    delay = Math.min(delay * 2, 30000);
  }
  function boot() {
    if (checking || enabled) return;
    checking = true;
    clearTimeout(timer);
    retry.disabled = true;
    request('/api/auth/readiness')
      .then(function (r) {
        if (!r.ok) throw Error('offline');
        return r.json();
      })
      .then(function (config) {
        if (!config || config.loginEnabled !== true) throw Error('offline');
        provider = config.providerLoginEnabled === true;
        configureSources(config.providerSources);
        return request(provider ? '/api/provider/me' : '/api/auth/me');
      })
      .then(function (r) {
        if (r.status === 401) {
          if (!provider || !session) return showForm();
          return session.resume(request).then(function (restored) {
            return restored ? openTV() : showForm();
          });
        }
        if (!r.ok) throw Error('offline');
        return r.json().then(function (account) {
          if (provider) return location.replace('tv.html');
          showForm();
          showAccount(account);
        });
      })
      .catch(reconnect);
  }
  retry.onclick = boot;
  window.addEventListener('online', boot);
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) location.reload();
  });
  boot();
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!enabled || submit.disabled) return;
    submit.disabled = true;
    loginStatus.textContent = '';
    var username = document.getElementById('username').value,
      password = document.getElementById('password').value;
    var device;
    (provider && session ? session.prepare() : Promise.resolve(null))
      .then(function (key) {
        device = key;
        return fetch(provider ? '/api/provider/login' : '/api/auth/login', {
          method: 'POST',
          mode: 'same-origin',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
          body: JSON.stringify({
            username: username,
            password: password,
            source: provider ? selectedSource : undefined,
            publicKey: device ? device.publicKey : undefined,
          }),
        });
      })
      .then(function (r) {
        if (!r.ok) {
          var message =
            r.status === 401
              ? 'Usuário ou senha inválidos.'
              : r.status === 429
                ? 'Muitas tentativas. Aguarde um minuto.'
                : r.status === 403
                  ? 'Não foi possível validar a origem do aplicativo.'
                  : 'Acesso temporariamente indisponível (HTTP ' + r.status + ').';
          return r
            .json()
            .catch(function () {
              return null;
            })
            .then(function (body) {
              if (body && body.code === 'provider_denied')
                message = 'O servidor do fornecedor recusou o acesso. Contate o suporte.';
              if (body && body.code === 'provider_busy')
                message = 'Servidor ocupado. Tente novamente em instantes.';
              loginStatus.textContent = message;
              return null;
            });
        }
        return r.json();
      })
      .then(function (r) {
        if (r) {
          if (provider) {
            form.reset();
            enabled = false;
            grid.hidden = true;
            return (session ? session.save(device, r.ticket) : Promise.resolve())
              .then(openTV)
              .catch(reconnect);
          } else showAccount(r);
        }
      })
      .catch(function () {
        loginStatus.textContent = 'Não foi possível conectar.';
      })
      .then(function () {
        if (enabled) submit.disabled = false;
      });
  });
})();
