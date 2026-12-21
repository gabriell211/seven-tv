'use strict';
(() => {
  const $ = (selector) => document.querySelector(selector);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const paths = {
    home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
    live: 'M8 6a7 7 0 0 0 0 12m8-12a7 7 0 0 1 0 12M5 3a11 11 0 0 0 0 18M19 3a11 11 0 0 1 0 18M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    movies: 'M3 9h18v10q0 2-2 2H5q-2 0-2-2zM3 9 2 5l18-3 1 4zM8 4l3 3m3-4 3 3',
    series: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2zM8 21h8M10 8l5 3-5 3z',
    watchlist: 'M5 5q0-2 2-2h10q2 0 2 2v16l-7-5-7 5z',
    favorites: 'M12 21 4 13C-4 5 6-1 12 6c6-7 16-1 8 7z',
    search: 'M17 10.5a6.5 6.5 0 1 0-13 0 6.5 6.5 0 0 0 13 0M15.5 15.5 21 21',
    user: 'M16 8a4 4 0 1 0-8 0 4 4 0 0 0 8 0M4 21v-1q0-5 8-5t8 5v1',
    lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    eye: 'M2 12Q12-3 22 12 12 27 2 12zM15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
    hide: 'M3 3l18 18M7 7q-3 2-5 5 6 9 14 6M11 5q6-1 11 7l-2 3',
    play: 'M6 4Q6 2 8 3L21 11Q23 12 21 13L8 21Q6 22 6 20Z',
    arrow: 'M4 12h16m-7-7 7 7-7 7',
    back: 'M20 12H4m7-7-7 7 7 7',
    close: 'M6 6l12 12M18 6 6 18',
    more: 'M9 5l7 7-7 7',
    down: 'M5 9l7 7 7-7',
    info: 'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0M12 11v5m0-9v.3',
    filter: 'M3 6h18M6 12h12M9 18h6',
    signout: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
    restart: 'M4 10a8 8 0 1 1 1 7M4 5v5h5',
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', paths[name]);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    if (name === 'play') svg.classList.add('solid');
    svg.append(path);
    return svg;
  }
  document.querySelectorAll('[data-icon]').forEach((node) => node.append(icon(node.dataset.icon)));
  function button(cls, label, symbol, action) {
    const node = el('button', cls, label);
    node.type = 'button';
    if (symbol) node.prepend(icon(symbol));
    node.onclick = action;
    return node;
  }

  const labels = {
    home: 'Início',
    live: 'Ao vivo',
    movies: 'Filmes',
    series: 'Séries',
    watchlist: 'Minha lista',
    favorites: 'Favoritos',
    search: 'Buscar',
  };
  const kinds = ['live', 'movies', 'series'];
  const caption = window.SevenTVLibrary.captionFor;
  const session = window.SevenTVSession;
  const send = (command) => window.SevenNative.postMessage(JSON.stringify(command));
  const itemPath = (item) => '/api/provider/items/' + encodeURIComponent(item.id);
  let view = 'home',
    scope = '',
    category = '',
    source,
    active = false;
  let loadId = 0,
    sheetId = 0,
    poll,
    toastTimer,
    typing,
    beforeSheet;
  let previous = 'home';
  let continueItems = [];
  let historyRevision = 0;
  const libraryStorageKey = 'seven.tv.mobile.library.v1';
  let library = null;
  let libraryCheck;
  let lastHomeSignature = '';

  function forgetLibrary() {
    library = null;
    lastHomeSignature = '';
    try { localStorage.removeItem(libraryStorageKey); } catch {}
  }
  function identifyLibrary(me) {
    if (typeof me?.libraryId !== 'string' || typeof me?.generation !== 'string') {
      library = null;
      return false;
    }
    const changed = library?.owner !== me.libraryId || library?.generation !== me.generation;
    if (changed) {
      let stored;
      try { stored = JSON.parse(localStorage.getItem(libraryStorageKey)); } catch {}
      library = stored?.owner === me.libraryId && stored?.generation === me.generation &&
        stored.entries && typeof stored.entries === 'object' && Array.isArray(stored.order)
        ? stored : { owner: me.libraryId, generation: me.generation, entries: {}, order: [] };
      if (stored && (stored.owner !== me.libraryId || stored.generation !== me.generation))
        try { localStorage.removeItem(libraryStorageKey); } catch {}
    }
    return changed;
  }
  function cached(url) {
    return library?.entries[url] || null;
  }
  function remember(url, data) {
    if (!library || data.state !== 'ready') return;
    library.entries[url] = data;
    library.order = library.order.filter((key) => key !== url);
    library.order.push(url);
    while (library.order.length > 16) delete library.entries[library.order.shift()];
    try {
      let value = JSON.stringify(library);
      while (value.length > 1200000 && library.order.length > 1) {
        delete library.entries[library.order.shift()];
        value = JSON.stringify(library);
      }
      localStorage.setItem(libraryStorageKey, value);
    } catch { /* Storage is optional; keep the current page in memory. */ }
  }
  function invalidateLibrary() {
    if (!library) return;
    library.entries = {};
    library.order = [];
    try { localStorage.removeItem(libraryStorageKey); } catch {}
  }
  function forgetCachedPage(url) {
    if (!library) return;
    delete library.entries[url];
    library.order = library.order.filter((key) => key !== url);
    try { localStorage.setItem(libraryStorageKey, JSON.stringify(library)); } catch {}
  }
  async function checkLibrary() {
    clearTimeout(libraryCheck);
    if (!active) return;
    let delay = 60000;
    try {
      const me = await api('/api/provider/me');
      delay = me.state === 'loading' ? 10000 : delay;
      const ownerChanged = library && library.owner !== me.libraryId;
      if (identifyLibrary(me)) {
        ++loadId;
        if (ownerChanged) {
          $('#home').replaceChildren();
          $('#grid').replaceChildren();
        }
        if (view === 'home') home(true);
        else catalog();
      }
    } catch { delay = 15000; }
    if (active) libraryCheck = setTimeout(checkLibrary, delay);
  }
  document.addEventListener('visibilitychange', () => {
    if (active && !document.hidden) checkLibrary();
  });

  function notify(message) {
    $('#toast').textContent = message;
    $('#toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      $('#toast').hidden = true;
    }, 3500);
  }
  async function request(url, body, timeout = 16000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {
        mode: 'same-origin',
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: controller.signal,
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await response.json().catch(() => null);
      if (response.status === 401 && active) {
        active = false;
        clearTimeout(poll);
        clearTimeout(libraryCheck);
        forgetLibrary();
        await session.clear();
        location.reload();
      }
      return { ok: response.ok, status: response.status, json: () => data };
    } finally {
      clearTimeout(timer);
    }
  }
  async function api(url, body, timeout) {
    const response = await request(url, body, timeout);
    const data = response.json();
    if (!response.ok || !data) throw { status: response.status, code: data?.code };
    return data;
  }
  const player = (window.SevenPlayer = createPlayback({
    send,
    api,
    notify,
    refresh() {
      if (!active) return;
      // Watch progress changes even when the provider catalog has not changed.
      forgetCachedPage('/api/provider/home');
      if (view === 'home') return home(true);
      const revision = ++historyRevision;
      api('/api/provider/home')
        .then((data) => {
          if (active && revision === historyRevision) continueItems = data.continueWatching || [];
        })
        .catch(() => {});
    },
    onOpen: dismiss,
  }));

  function choices(container, options, selected, change) {
    container.replaceChildren();
    for (const [key, name] of options) {
      const option = button('', name, null, () => {
        if (selected === key) return;
        selected = key;
        for (const child of container.children) child.setAttribute('aria-pressed', String(child === option));
        change(key);
      });
      option.setAttribute('aria-pressed', String(selected === key));
      container.append(option);
    }
  }
  function loginForm(config) {
    const sources = config.providerSources || [];
    source = sources.length ? sources[0].id : undefined;
    $('#sources').hidden = !sources.length;
    choices(
      $('#sources'),
      sources.map((s) => [s.id, s.label]),
      source,
      (key) => {
        source = key;
        $('#password').value = $('#login-error').textContent = '';
      }
    );
    $('#boot').hidden = true;
    $('#access').hidden = false;
  }
  function enter(me) {
    send({ op: 'flush' });
    identifyLibrary(me);
    active = true;
    $('#boot').hidden = $('#access').hidden = true;
    $('#app').hidden = false;
    navigate('home');
    libraryCheck = setTimeout(checkLibrary, 60000);
  }
  async function boot() {
    $('#offline').hidden = true;
    $('#offline-art').hidden = true;
    $('#boot .video-loader').hidden = false;
    try {
      const config = await api('/api/auth/readiness');
      if (!config.loginEnabled || !config.providerLoginEnabled) throw Error('readiness');
      const me = await request('/api/provider/me');
      if (me.ok) return enter(me.json());
      if (me.status !== 401) throw Error('network');
      if (await session.resume(request)) {
        const resumed = await request('/api/provider/me');
        if (resumed.ok) return enter(resumed.json());
      }
      loginForm(config);
    } catch (error) {
      const network = error instanceof TypeError || error?.name === 'AbortError' || !navigator.onLine;
      $('#offline-art').hidden = !network;
      $('#offline img[src="seven-logo.svg"]').hidden = network;
      $('#offline h1').textContent = network ? 'Rede indisponível' : 'Serviço indisponível';
      $('#offline p').textContent = network ? 'Verifique sua conexão e tente novamente.' : 'Tente novamente em instantes.';
      $('#offline').hidden = false;
      $('#boot .video-loader').hidden = true;
    }
  }
  $('#retry').onclick = boot;
  $('#subscribe').onclick = () => send({ op: 'subscribe' });
  $('#reveal').onclick = () => {
    const hidden = $('#password').type === 'password';
    $('#password').type = hidden ? 'text' : 'password';
    $('#reveal').setAttribute('aria-label', hidden ? 'Ocultar senha' : 'Mostrar senha');
    $('#reveal').replaceChildren(icon(hidden ? 'hide' : 'eye'));
  };
  $('#login').onsubmit = async (event) => {
    event.preventDefault();
    if ($('#enter').disabled) return;
    const username = $('#username').value.trim(),
      password = $('#password').value;
    if (!username || !password) {
      $('#login-error').textContent = 'Preencha o usuário e a senha.';
      return;
    }
    $('#login-error').textContent = '';
    if ($('#password').type === 'text') $('#reveal').click();
    $('#login')
      .querySelectorAll('input,button')
      .forEach((node) => {
        node.disabled = true;
      });
    $('#enter').setAttribute('aria-busy', 'true');
    try {
      const key = await session.prepare();
      const data = await api(
        '/api/provider/login',
        { username, password, source, publicKey: key?.publicKey },
        45000
      );
      $('#password').value = '';
      await session.save(key, data.ticket);
      const me = await api('/api/provider/me');
      enter(me);
    } catch (error) {
      $('#login-error').textContent =
        error.status === 401
          ? 'Confira o usuário, a senha e a fonte selecionada.'
          : error.status === 429
            ? 'Muitas tentativas. Aguarde um minuto.'
            : 'Não foi possível entrar. Tente novamente em instantes.';
    } finally {
      $('#enter').removeAttribute('aria-busy');
      $('#login')
        .querySelectorAll('input,button')
        .forEach((node) => {
          node.disabled = false;
        });
    }
  };

  function art(item, eager = false) {
    const box = el('span', 'cover ' + item.kind);
    box.append(el('span', 'fallback', item.seriesTitle || item.title));
    box.setAttribute('aria-hidden', 'true');
    if (/^\/api\/provider\/items\/[a-f0-9-]{36}\/art$/.test(item.artwork)) {
      const img = el('img');
      img.alt = '';
      img.loading = eager ? 'eager' : 'lazy';
      img.decoding = 'async';
      img.onload = () => {
        if (img.naturalWidth > 0) box.classList.add('visible');
        else img.remove();
      };
      img.onerror = () => img.remove();
      img.src = item.artwork + (library?.generation ? '?v=' + encodeURIComponent(library.generation) : '');
      box.append(img);
    }
    return box;
  }
  function time(seconds) {
    const mins = Math.floor(seconds / 60);
    return [mins >= 60 ? Math.floor(mins / 60) : null, mins % 60, Math.floor(seconds % 60)]
      .filter((n) => n !== null)
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
  }
  function episodeName(item) {
    return item.episode != null
      ? (item.season == null ? '' : 'T' + item.season + ' · ') + 'E' + item.episode
      : '';
  }
  function resumeFor(item) {
    return continueItems.find(
      (row) =>
        row.id === item.id || (item.episodeCount && item.seriesTitle && item.seriesTitle === row.seriesTitle)
    );
  }
  function card(item, recent = false) {
    const channel = item.kind === 'live';
    const node = button('card ' + (recent ? 'recent' : item.kind), '', null, () =>
      recent || channel ? player.play(item) : details(item)
    );
    node.dataset.id = item.id;
    const image = art(item);
    if (recent) {
      const progress = el('progress');
      progress.max = item.duration;
      progress.value = item.resumeAt;
      progress.setAttribute('aria-label', 'Assistido');
      image.append(progress, icon('play'), el('span', 'stamp', time(item.resumeAt)));
    }
    const name = recent ? item.seriesTitle || item.title : caption(item).title;
    node.setAttribute(
      'aria-label',
      [name, recent && episodeName(item), recent && time(item.resumeAt)].filter(Boolean).join(' · ')
    );
    node.append(image, el('strong', '', name));
    if (recent)
      node.append(
        el(
          'small',
          '',
          [episodeName(item), Math.max(1, Math.ceil((item.duration - item.resumeAt) / 60)) + ' min restantes']
            .filter(Boolean)
            .join('  •  ')
        )
      );
    return node;
  }
  function row(title, items, target, container = $('#home')) {
    if (!items?.length) return;
    const section = el('section', 'row');
    if (!target) section.id = 'continue';
    const heading = el('div', 'row-heading');
    heading.append(el('h2', '', title));
    if (target) {
      const link = button('more', 'Ver tudo', null, () => navigate(target));
      link.append(icon('more'));
      link.setAttribute('aria-label', 'Ver tudo em ' + title);
      heading.append(link);
    }
    const track = el('div', 'rail');
    for (const item of items) track.append(card(item, !target));
    section.append(heading, track);
    container.append(section);
  }
  function spotlight(data, oldSlide, container = $('#home')) {
    const slides = [];
    for (let n = 0; n < 5; n++) {
      for (const item of [data.movies[n], data.series[n]]) if (item) slides.push(item);
    }
    if (!slides.length) return;
    const track = el('div', 'highlights'),
      dots = el('div', 'dots');
    track.setAttribute('aria-label', 'Destaques');
    slides.slice(0, 5).forEach((item, index) => {
      const cur = caption(item);
      const frame = el('article', 'hero');
      const copy = el('div', 'copy');
      const meta = [
        item.kind === 'series' ? 'Série' : 'Filme',
        cur.year,
        cur.category,
        item.seasonCount ? item.seasonCount + (item.seasonCount === 1 ? ' temporada' : ' temporadas') : '',
      ];
      copy.append(el('h1', '', cur.title), el('p', '', meta.filter(Boolean).join('  •  ')));
      const actions = el('div', 'actions');
      const watch = button('primary', resumeFor(item) ? 'Continuar' : 'Assistir', 'play', () => {
        const resume = resumeFor(item);
        if (resume) player.play(resume);
        else if (item.episodeCount && item.seriesTitle) details(item, true);
        else player.play(item);
      });
      const info = button('secondary', 'Detalhes', 'info', () => details(item));
      actions.append(watch, info);
      copy.append(actions);
      frame.append(art(item, index === 0), copy);
      track.append(frame);
      const dot = button('', '', null, () =>
        track.scrollTo({ left: index * track.clientWidth, behavior: 'smooth' })
      );
      dot.setAttribute('aria-label', 'Destaque ' + (index + 1));
      dots.append(dot);
    });
    const select = () => {
      const index = Math.round(track.scrollLeft / track.clientWidth);
      [...dots.children].forEach((dot, i) => dot.setAttribute('aria-pressed', String(i === index)));
    };
    track.onscroll = select;
    container.append(track);
    if (dots.children.length > 1) container.append(dots);
    return () => {
      track.scrollLeft = oldSlide;
      select();
    };
  }
  function loading() {
    const loader = el('div', 'video-loader');
    loader.setAttribute('aria-label', 'Abrindo catálogo');
    $('#status').replaceChildren(loader);
  }
  function problem(node, retry) {
    node.replaceChildren(
      el('p', '', 'Não foi possível abrir esta seção.'),
      button('secondary', 'Tentar novamente', 'restart', retry)
    );
  }
  async function home(background = false) {
    const epoch = ++loadId;
    ++historyRevision;
    clearTimeout(poll);
    const key = '/api/provider/home';
    const saved = cached(key);
    if (!saved && !background && !$('#home').childElementCount) loading();
    try {
      const data = saved || await api(key);
      if (epoch !== loadId) return;
      if (data.state === 'error' && !data.total) throw Error('catalog');
      if (!saved) remember(key, data);
      const signature = JSON.stringify(data);
      if (data.state === 'loading') poll = setTimeout(() => home(true), data.total ? 10000 : 2000);
      if (background && $('#home').childElementCount && signature === lastHomeSignature) return;
      const oldSlide = $('.highlights')?.scrollLeft || 0;
      const offsets = [...document.querySelectorAll('.rail')].map((node) => node.scrollLeft);
      continueItems = data.continueWatching || [];
      const previous = $('#home');
      const ready = document.createElement('div');
      ready.id = 'home';
      const restoreSlide = spotlight(data, oldSlide, ready);
      row('Continuar assistindo', continueItems, null, ready);
      row('Canais ao vivo', data.channels, 'live', ready);
      row('Filmes em destaque', data.movies, 'movies', ready);
      row('Séries em destaque', data.series, 'series', ready);
      previous.replaceWith(ready);
      $('#status').replaceChildren();
      restoreSlide?.();
      lastHomeSignature = signature;
      document.querySelectorAll('.rail').forEach((node, i) => {
        node.scrollLeft = offsets[i] || 0;
      });
      if (data.state === 'loading') {
        if (!$('#home').childElementCount) loading();
      } else if (!$('#home').childElementCount) $('#status').textContent = 'Nenhum título disponível.';
    } catch {
      if (epoch === loadId && !$('#home').childElementCount) problem($('#status'), () => home(true));
    }
  }

  async function catalog(cursor = '') {
    const epoch = ++loadId;
    clearTimeout(poll);
    const query = view === 'search' ? $('#query').value.trim() : '';
    if (view === 'search' && !query) {
      $('#grid').replaceChildren();
      $('#status').textContent = 'Digite o nome do que quer assistir.';
      return;
    }
    const kind = kinds.includes(view) ? view : scope;
    const collection = ['favorites', 'watchlist'].includes(view) ? view : '';
    const groups = !cursor && !category && kinds.includes(view);
    const params = new URLSearchParams({
      kind,
      collection,
      category,
      cursor,
      query,
      groupSeries: '1',
      groups: groups ? '1' : '0',
    });
    const key = '/api/provider/catalog?' + params;
    const saved = cached(key);
    if (!saved && !cursor && !$('#grid').childElementCount) loading();
    try {
      const data = saved || await api(key);
      if (epoch !== loadId) return;
      if (data.state === 'error' && !data.items.length) throw Error('catalog');
      if (!saved) remember(key, data);
      if (groups) {
        $('#category').replaceChildren(new Option('Todas as categorias', ''));
        for (const group of data.groups || []) {
          $('#category').add(new Option(caption({ category: group }).category, group));
        }
        $('#categories').hidden = !data.groups?.length;
      }
      const grid = $('#grid');
      grid.classList.toggle('channels', kind === 'live');
      const cards = document.createDocumentFragment();
      for (const item of data.items) {
        if (kind === 'live') {
          const entry = el('div', 'station');
          const info = button('icon', '', 'info', () => details(item));
          info.setAttribute('aria-label', 'Informações de ' + item.title);
          entry.append(card(item), info);
          cards.append(entry);
        } else cards.append(card(item));
      }
      if (cursor) grid.append(cards);
      else grid.replaceChildren(cards);
      $('#status').replaceChildren();
      if (data.next)
        $('#status').append(button('secondary', 'Mostrar mais', 'down', () => catalog(data.next)));
      if (!grid.childElementCount) {
        if (data.state === 'loading') {
          loading();
          poll = setTimeout(() => catalog(), 3000);
        } else
          $('#status').textContent = collection
            ? 'Você ainda não salvou títulos nesta seção.'
            : 'Nenhum resultado encontrado.';
      }
    } catch {
      if (epoch === loadId) problem($('#status'), () => catalog(cursor));
    }
  }

  function navigate(next) {
    if (next === 'search' && view !== 'search') previous = view;
    view = next;
    category = '';
    scope = ['favorites', 'watchlist'].includes(view) ? 'movies' : '';
    clearTimeout(typing);
    clearTimeout(poll);
    $('#query').value = '';
    if (next !== 'home') {
      $('#home').replaceChildren();
      lastHomeSignature = '';
    } else $('#grid').replaceChildren();
    $('#filters').hidden = next === 'home';
    $('#categories').hidden = true;
    $('#heading').textContent = next === 'favorites' ? 'Minha lista' : labels[next];
    $('#search-bar').hidden = next !== 'search';
    $('#saved').hidden = !['favorites', 'watchlist'].includes(view);
    if (!$('#saved').hidden)
      choices(
        $('#saved'),
        [
          ['watchlist', 'Salvos'],
          ['favorites', 'Favoritos'],
        ],
        next,
        navigate
      );
    $('#scopes').hidden = $('#saved').hidden && next !== 'search';
    if (!$('#scopes').hidden) {
      const options = kinds.map((k) => [k, labels[k]]);
      if (next === 'search') options.unshift(['', 'Tudo']);
      choices($('#scopes'), options, scope, (value) => {
        scope = value;
        catalog();
      });
    }
    document.querySelectorAll('nav button').forEach((btn) => {
      const chosen = next === 'favorites' ? 'watchlist' : next;
      if (btn.dataset.view === chosen) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    $('#search').replaceChildren(icon(next === 'search' ? 'close' : 'search'));
    $('#search').setAttribute('aria-label', next === 'search' ? 'Fechar busca' : 'Buscar');
    window.scrollTo(0, 0);
    if (next === 'home') home();
    else catalog();
    if (next === 'search') $('#query').focus();
  }
  for (const name of ['home', ...kinds, 'watchlist']) {
    const tab = button('', labels[name], name, () => navigate(name));
    tab.dataset.view = name;
    $('nav').append(tab);
  }
  $('#search').onclick = () => navigate(view === 'search' ? previous : 'search');
  $('#category').onchange = (event) => {
    category = event.target.value;
    catalog();
  };
  $('#query').oninput = () => {
    clearTimeout(typing);
    clearTimeout(poll);
    ++loadId;
    if (!$('#query').value.trim()) return catalog();
    $('#status').replaceChildren();
    typing = setTimeout(() => catalog(), 300);
  };

  function showSheet() {
    beforeSheet = document.activeElement;
    $('#contents').replaceChildren();
    $('#modal').hidden = false;
    $('#app').inert = true;
    document.body.classList.add('dialog');
    $('#sheet').scrollTop = 0;
    $('#sheet .close').focus({ preventScroll: true });
    return ++sheetId;
  }
  function dismiss() {
    if ($('#modal').hidden) return false;
    ++sheetId;
    $('#modal').hidden = true;
    $('#app').inert = false;
    document.body.classList.remove('dialog');
    beforeSheet?.focus({ preventScroll: true });
    return true;
  }
  $('#sheet .close').onclick = dismiss;
  $('#modal').onclick = (event) => {
    if (event.target === $('#modal')) dismiss();
  };
  $('#profile').onclick = () => {
    showSheet();
    const heading = el('h1', '', 'Minha conta');
    heading.id = 'sheet-title';
    const exit = button('secondary wide', 'Sair da conta', 'signout', async () => {
      exit.disabled = true;
      active = false;
      ++loadId;
      clearTimeout(poll);
      clearTimeout(libraryCheck);
      forgetLibrary();
      await Promise.all([session.clear(), api('/api/provider/logout', {}, 6000).catch(() => {})]);
      send({ op: 'clear' });
    });
    $('#contents').append(heading, el('p', '', 'Seven TV para Android  ·  1.0.1'), exit);
  };
  function saveControls(item, container) {
    const initial = {};
    for (const [key, prop] of [
      ['favorites', 'favorite'],
      ['watchlist', 'listed'],
    ]) {
      const toggle = button('save', labels[key], key, async () => {
        const enabled = toggle.getAttribute('aria-pressed') !== 'true';
        toggle.disabled = true;
        try {
          await api(itemPath(item) + '/save', { collection: key, enabled });
          invalidateLibrary();
          toggle.setAttribute('aria-pressed', String(enabled));
          item[prop] = enabled;
          if (view === key) catalog();
          notify((enabled ? 'Adicionado a ' : 'Removido de ') + labels[key]);
        } catch {
          notify('Não foi possível alterar a lista.');
        } finally {
          toggle.disabled = false;
        }
      });
      toggle.setAttribute('aria-pressed', String(!!item[prop]));
      toggle.disabled = typeof item[prop] !== 'boolean';
      initial[prop] = toggle;
      container.append(toggle);
    }
    return (info) => {
      for (const [prop, toggle] of Object.entries(initial)) {
        if (typeof item[prop] === 'boolean') continue;
        toggle.setAttribute('aria-pressed', String(!!info[prop]));
        toggle.disabled = false;
      }
    };
  }
  function details(item, autoplay = false) {
    const epoch = showSheet();
    const root = $('#contents');
    const channel = item.kind === 'live',
      grouped = !!(item.episodeCount && item.seriesTitle);
    const summary = el('div', 'summary');
    const text = el('div');
    const heading = el('h1', '', caption(item).title);
    heading.id = 'sheet-title';
    const meta = el('p', '', [caption(item).year, caption(item).category].filter(Boolean).join(' · '));
    text.append(
      el('small', 'eyebrow', channel ? 'Canal' : item.kind === 'series' ? 'Série' : 'Filme'),
      heading,
      meta
    );
    summary.append(art(item, true), text);
    const resume = resumeFor(item);
    let first = null;
    const play = button(
      'primary wide',
      resume ? 'Continuar  ·  ' + time(resume.resumeAt) : 'Assistir',
      'play',
      () => player.play(resume || first || item)
    );
    play.disabled = grouped && !resume;
    const actions = el('div', 'save-actions');
    const sync = saveControls(item, actions);
    if (resume) actions.append(button('save', 'Do início', 'restart', () => player.play(resume, true)));
    const description = el('div', 'synopsis');
    root.append(summary, play, actions, description);
    api(itemPath(item) + '/info', null, 32000)
      .then((info) => {
        if (sheetId !== epoch) return;
        sync(info);
        if (!info.available) return;
        meta.textContent = [
          info.year || caption(item).year,
          info.genre || caption(item).category,
          info.durationMinutes ? info.durationMinutes + ' min' : '',
          info.rating ? '★ ' + info.rating : '',
        ]
          .filter(Boolean)
          .join('  ·  ');
        if (info.synopsis) description.append(el('p', '', info.synopsis));
      })
      .catch(() => {
        if (epoch === sheetId) sync({});
      });
    if (channel) {
      api(itemPath(item) + '/epg', null, 30000)
        .then((guide) => {
          if (sheetId !== epoch || !guide.available) return;
          if (guide.current?.title) description.append(el('p', '', 'Agora · ' + guide.current.title));
          if (guide.next?.title) description.append(el('p', '', 'A seguir · ' + guide.next.title));
        })
        .catch(() => {});
    }
    if (!grouped) return;
    const seasons = el('select');
    seasons.setAttribute('aria-label', 'Temporada');
    const episodes = el('div', 'episodes');
    const more = el('div', 'episode-more');
    const picker = el('label', 'chooser');
    picker.append(icon('series'), seasons, icon('down'));
    picker.hidden = true;
    root.append(picker, episodes, more);
    let revision = 0;
    async function load(season = '', cursor = '') {
      const task = ++revision;
      const params = new URLSearchParams({ season, cursor });
      const key = itemPath(item) + '/episodes?' + params;
      const saved = cached(key);
      if (!saved) more.replaceChildren(el('div', 'video-loader'));
      try {
        const data = saved || await api(key);
        if (epoch !== sheetId || task !== revision) return;
        if (!saved) remember(key, { ...data, state: 'ready' });
        if (!season && !cursor && data.seasons?.length) {
          const options = data.seasons;
          for (const row of options)
            seasons.add(
              new Option(
                row.season == null ? 'Outros episódios' : 'Temporada ' + row.season,
                String(row.season ?? 'unknown')
              )
            );
          const initial = options.find((row) => row.season === 1) || options[0];
          seasons.value = String(initial.season ?? 'unknown');
          picker.hidden = false;
          if (data.seasons.length > 1) return load(seasons.value);
        }
        if (!first && data.items.length) {
          first = data.items[0];
          play.disabled = false;
          if (!resume)
            play.lastChild.textContent = 'Assistir  ·  ' + (episodeName(first) || 'Primeiro episódio');
          if (autoplay) {
            autoplay = false;
            player.play(first);
          }
        }
        const ready = document.createDocumentFragment();
        for (const ep of data.items) {
          const epButton = button('episode', '', 'play', () => player.play(ep));
          const copy = el('span');
          copy.append(el('strong', '', ep.episode == null ? ep.title : 'Episódio ' + ep.episode));
          if (ep.id === resume?.id) copy.append(el('small', '', 'Continuar em ' + time(resume.resumeAt)));
          epButton.append(copy, icon('more'));
          ready.append(epButton);
        }
        if (cursor) episodes.append(ready);
        else episodes.replaceChildren(ready);
        more.replaceChildren();
        if (data.next)
          more.append(button('secondary', 'Mais episódios', 'down', () => load(season, data.next)));
        if (!episodes.childElementCount) more.textContent = 'Nenhum episódio disponível.';
      } catch {
        if (epoch === sheetId && task === revision) problem(more, () => load(season, cursor));
      }
    }
    seasons.onchange = () => {
      autoplay = false;
      load(seasons.value);
    };
    load();
  }

  window.SevenBack = () => {
    if (player.close() || dismiss()) return true;
    if (!active || view === 'home') return false;
    navigate(view === 'search' ? previous : 'home');
    return true;
  };
  boot();
})();
