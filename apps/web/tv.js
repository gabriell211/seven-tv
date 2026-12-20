(function () {
  'use strict';
  var playingItem = null,
    playProgress = null,
    lastSave = Promise.resolve(),
    hls = null,
    vod = null,
    stopUrl = null,
    lastFocus = null,
    playSequence = 0,
    playbackRequest = null,
    favoritePending = new Set();
  var nodes = {};
  [
    'status',
    'home-view',
    'settings-view',
    'settings-library',
    'settings-logout',
    'content-toolbar',
    'catalog-view',
    'header-search',
    'header-bell',
    'header-user',
    'header-notices',
    'category-heading',
    'player-favorite',
    'player-watchlist',
    'player-feedback',
    'category-list',
    'preview-placeholder',
    'results',
    'q',
    'category',
    'search',
    'section-title',
    'back-series',
    'prev',
    'next',
    'page',
    'player-panel',
    'player-title',
    'player-status',
    'buffer-info',
    'video',
    'logout',
    'live-list',
    'live-grid',
    'live-favorites',
    'live-modes',
    'header-home',
    'player-label',
    'live-programming',
    'vod-modes',
    'vod-all',
    'vod-favorites',
    'vod-watchlist',
    'vod-grid',
    'vod-list',
    'video-stage',
    'video-loader',
    'playback-error-art',
    'live-controls',
    'live-stop',
    'live-mute',
    'live-volume',
    'live-edge',
    'live-toggle',
    'live-toggle-icon',
    'live-captions',
    'live-settings',
    'live-settings-panel',
    'live-quality',
    'live-quality-label',
    'live-resolution',
    'live-fit',
    'live-fullscreen',
    'vod-controls',
    'vod-elapsed',
    'vod-seek',
    'vod-duration',
    'vod-rewind',
    'vod-stop',
    'vod-toggle',
    'vod-forward',
    'vod-next-episode',
    'vod-mute',
    'vod-volume',
    'vod-captions',
    'vod-fullscreen',
  ].forEach(function (id) {
    nodes[id] = document.getElementById(id);
  });
  var lgWebOS = /webOS|web0s|NetCast/i.test(navigator.userAgent || '');
  function hasHlsEngine() {
    try {
      return !!(window.Hls && window.Hls.isSupported());
    } catch (error) {
      return false;
    }
  }
  function playbackMode(type) {
    return window.SevenTVVodBuffer.playbackMode(nodes.video, navigator.userAgent, type, hasHlsEngine());
  }
  var engines = {
    native: 'Nativo do navegador',
    mse: 'Modo de compatibilidade',
    unsupported: 'Indisponível neste navegador',
  };
  document.getElementById('vod-engine').textContent = 'HLS · ' + engines[playbackMode('hls').engine];
  function playVideo(video, onError) {
    try {
      var result = video.play();
      if (result && typeof result.catch === 'function') result.catch(onError || function () {});
    } catch (e) {
      if (onError) onError(e);
    }
  }

  function el(tag, text) {
    var node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  function syncSelectedChannel() {
    Array.prototype.forEach.call(nodes.results.querySelectorAll('[data-channel-id]'), function (button) {
      button.setAttribute(
        'aria-pressed',
        String(!!playingItem && playingItem.id === button.getAttribute('data-channel-id'))
      );
    });
  }
  var liveHideTimer = null,
    focusOnLiveStart = false,
    stageAnchor = null;
  function focusLivePlayer() {
    nodes['player-panel'].scrollTop = 0;
    nodes['live-programming'].scrollTop = 0;
    nodes['live-toggle'].focus();
    showLiveControls();
  }
  function focusPlayingChannel() {
    focusOnLiveStart = false;
    nodes['player-panel'].scrollTop = 0;
    nodes['live-programming'].scrollTop = 0;
    var card = nodes.results.querySelector('[data-channel-id][aria-pressed=true]');
    if (!card || !card.getClientRects().length) {
      library.restoreFocus();
      return;
    }
    lastFocus = card;
    var rect = card.getBoundingClientRect(),
      feed = nodes.results.parentNode.getBoundingClientRect(),
      search = nodes.search.getBoundingClientRect();
    card.focus({ preventScroll: true });
    if (rect.top < Math.max(0, feed.top, search.bottom) || rect.bottom > Math.min(feed.bottom, window.innerHeight))
      card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function liveActive() {
    return !!playingItem && playingItem.kind === 'live';
  }
  var liveStatusTimer = null,
    liveGuideTimer = null,
    disposeLivePlayback = null,
    liveStatusEpoch = 0;
  function renderLiveState(state) {
    if (!liveActive()) return;
    var confirmed = state === 'live';
    nodes['player-label'].textContent = confirmed ? '● AO VIVO' : '';
    nodes['player-label'].hidden = !confirmed;
    nodes['live-edge'].hidden = !confirmed;
    Array.prototype.forEach.call(nodes.results.querySelectorAll('[data-channel-id]'), function (button) {
      var badge = button.querySelector('.channel-live-badge');
      if (!badge) return;
      var visible = confirmed && button.getAttribute('data-channel-id') === playingItem.id;
      badge.textContent = visible ? '● AO VIVO' : '';
      badge.hidden = !visible;
      badge.setAttribute('data-live-state', visible ? 'live' : 'unknown');
    });
  }
  function resetLiveMonitoring() {
    liveStatusEpoch++;
    if (disposeLivePlayback) disposeLivePlayback();
    disposeLivePlayback = null;
    clearTimeout(liveStatusTimer);
    clearTimeout(liveGuideTimer);
    Array.prototype.forEach.call(
      nodes.results.querySelectorAll('.channel-live-badge'),
      function (badge) {
        badge.textContent = '';
        badge.hidden = true;
        badge.setAttribute('data-live-state', 'unknown');
      }
    );
    nodes['player-label'].hidden = liveActive();
    nodes['live-edge'].hidden = true;
    nodes['live-programming'].hidden = true;
    nodes['live-programming'].textContent = '';
  }
  function renderGuide(data) {
    var list = nodes['live-programming'],
      now = Date.now(),
      today = new Date(now),
      rows = [],
      active = list.contains(document.activeElement) ? document.activeElement : null;
    function add(program, current) {
      if (!program || typeof program.title !== 'string' || !program.title.trim() ||
          !Number.isFinite(program.start) || !Number.isFinite(program.end) ||
          program.start <= 0 || program.end <= program.start || program.end > 8640000000000000)
        return;
      rows.push({ program: program, current: current });
    }
    if (data && data.available) {
      add(data.current, true);
      var upcoming = Array.isArray(data.upcoming) ? data.upcoming : [data.next];
      upcoming.slice(0, 8).forEach(function (program) { add(program, false); });
    }
    function time(value) {
      return new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    }
    function duration(minutes) {
      var hours = Math.floor(minutes / 60), rest = minutes % 60;
      return hours ? hours + 'h' + (rest ? ' ' + rest + ' min' : '') : rest + ' min';
    }
    // Reuse the rows on minute updates so a focused programme stays in view.
    var next = true, restore = null;
    var selected = active && active.getAttribute('data-start');
    rows.forEach(function (entry, i) {
      var program = entry.program, current = entry.current,
        row = list.children[i] || document.createElement('li'),
        start = new Date(program.start),
        minutes = Math.ceil((program.end - (current ? Math.max(now, program.start) : program.start)) / 60000);
      row.textContent = '';
      row.tabIndex = 0;
      row.setAttribute('data-start', String(program.start));
      row.className = 'guide-row';
      if (current) row.setAttribute('aria-current', 'time');
      else row.removeAttribute('aria-current');
      var slot = el('span', time(program.start) + ' – ' + time(program.end));
      slot.className = 'guide-time';
      if (start.toDateString() !== today.toDateString()) {
        var day = new Date(now);
        day.setDate(today.getDate() + 1);
        slot.appendChild(el('small', start.toDateString() === day.toDateString() ? 'Amanhã' :
          start.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })));
      }
      row.appendChild(slot);
      var title = el('span', '');
      title.className = 'guide-title';
      if (current || next) title.appendChild(el('span', current ? 'Agora' : 'A seguir')).className = 'guide-label';
      if (!current) next = false;
      title.appendChild(el('strong', program.title.trim()));
      row.appendChild(title);
      var detail = current ? (minutes <= 1 ? 'Menos de 1 min' : 'Restam ' + duration(minutes)) : duration(minutes);
      row.appendChild(el('span', detail)).className = 'guide-duration';
      if (current) {
        var progress = document.createElement('progress');
        progress.max = program.end - program.start;
        progress.value = Math.max(0, Math.min(progress.max, now - program.start));
        progress.setAttribute('aria-label', 'Tempo decorrido do programa');
        row.appendChild(progress);
      }
      if (!row.parentNode) list.appendChild(row);
      if (selected === String(program.start)) restore = row;
    });
    while (list.children.length > rows.length) list.removeChild(list.lastChild);
    list.hidden = !rows.length;
    if (active && restore !== active) (restore || list.firstChild || nodes['live-toggle']).focus();
  }
  function startLiveMonitoring(data, item, onStopped) {
    if (!liveActive()) return;
    resetLiveMonitoring();
    var epoch = liveStatusEpoch;
    function active() {
      return epoch === liveStatusEpoch && liveActive() && playingItem.id === item.id;
    }
    var stream = /^\/api\/provider\/streams\/([a-f0-9-]{36})\/index\.m3u8$/.exec(data.url);
    renderLiveState(stream ? 'checking' : 'unknown');
    function poll() {
      if (!active()) return;
      fetch('/api/provider/streams/' + stream[1] + '/status', {
        credentials: 'same-origin',
        cache: 'no-store',
      })
        .then(function (r) {
          if (!r.ok) return { state: r.status === 404 ? 'expired' : 'unavailable' };
          return r.json();
        })
        .then(function (s) {
          if (!active()) return;
          renderLiveState(s.state);
          if (['ended', 'interrupted', 'expired'].indexOf(s.state) !== -1 && !nodes.video.paused)
            onStopped();
        })
        .catch(function () {
          if (active()) renderLiveState('interrupted');
        })
        .then(function () {
          if (active()) liveStatusTimer = setTimeout(poll, 5000);
        });
    }
    function guide() {
      if (!active()) return;
      fetch('/api/provider/items/' + encodeURIComponent(item.id) + '/epg', {
        credentials: 'same-origin',
        cache: 'no-store',
      })
        .then(function (r) {
          if (!r.ok) throw Error('guide');
          return r.json();
        })
        .then(function (g) {
          if (active()) renderGuide(g);
        })
        .catch(function () {
          if (active()) renderGuide(null);
        })
        .then(function () {
          if (active()) liveGuideTimer = setTimeout(guide, 60000);
        });
    }
    if (stream) poll();
    guide();
  }
  // A webOS TV can advertise native HLS but fail to decode its first segment.
  // Switch engines on the existing session so there is only one provider connection.
  function startLiveVideo(sequence, fallback, onStopped) {
    var video = nodes.video,
      timer = null,
      disposed = false,
      attempt = 0;
    function active() {
      return !disposed && sequence === playSequence && liveActive();
    }
    function disarm() {
      clearTimeout(timer);
      timer = null;
    }
    function arm() {
      if (!active() || timer !== null) return;
      var position = video.currentTime;
      timer = setTimeout(function () {
        timer = null;
        if (!active()) return;
        if (video.videoWidth && video.currentTime > position) arm();
        else recover();
      }, fallback ? 12000 : 22000);
    }
    function recover() {
      if (!active()) return;
      disarm();
      if (!fallback) return liveFailure('Não foi possível reproduzir este canal.');
      var activate = fallback;
      fallback = null;
      try {
        activate();
        showVideoLoader(true);
        begin();
      } catch (error) {
        liveFailure('Não foi possível reproduzir este canal.');
      }
    }
    function begin() {
      var token = ++attempt;
      arm();
      playVideo(video, function (error) {
        if (!active() || token !== attempt || (error && error.name === 'AbortError')) return;
        if (error && error.name === 'NotAllowedError') {
          disarm();
          showVideoLoader(false);
          nodes['player-status'].textContent = 'Pressione reproduzir para começar.';
        } else recover();
      });
    }
    function update(event) {
      if (!active()) return;
      if (event.type === 'error' && video.error) return recover();
      if (event.type === 'ended' && video.ended) return onStopped();
      if (event.type === 'pause' && video.paused) disarm();
      if (event.type === 'play' && !video.paused) arm();
    }
    var events = ['error', 'ended', 'play', 'pause'];
    events.forEach(function (name) { video.addEventListener(name, update); });
    disposeLivePlayback = function () {
      disposed = true;
      disarm();
      events.forEach(function (name) { video.removeEventListener(name, update); });
    };
    begin();
  }
  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function liveFullscreen() {
    return (
      fullscreenElement() === nodes['video-stage'] ||
      nodes['video-stage'].classList.contains('live-expanded')
    );
  }
  function syncFullscreen() {
    var full = liveFullscreen(),
      leaving = !full && nodes['video-stage'].hasAttribute('data-focus-scope');
    nodes['live-fullscreen'].setAttribute('aria-label', full ? 'Sair da tela cheia' : 'Tela cheia');
    nodes['live-fullscreen'].title = full ? 'Sair da tela cheia' : 'Tela cheia';
    if (liveActive() && full) nodes['video-stage'].setAttribute('data-focus-scope', '');
    else nodes['video-stage'].removeAttribute('data-focus-scope');
    // Some browsers consume Back themselves. Only the exit event can safely focus the list.
    if (leaving && liveActive() && document.body.getAttribute('data-layout') === 'live')
      focusPlayingChannel();
    showLiveControls();
  }
  function exitLiveFullscreen() {
    if (!liveFullscreen()) return false;
    var stage = nodes['video-stage'];
    stage.classList.remove('live-expanded');
    document.body.classList.remove('live-fullscreen-open');
    if (stageAnchor && stageAnchor.parentNode) {
      stageAnchor.parentNode.insertBefore(stage, stageAnchor);
      stageAnchor.remove();
      stageAnchor = null;
    }
    if (fullscreenElement() === stage) {
      var exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit)
        try {
          Promise.resolve(exit.call(document)).catch(function () {});
        } catch (e) {}
    }
    syncFullscreen();
    return true;
  }
  function toggleLiveFullscreen() {
    if (!liveActive()) return;
    if (exitLiveFullscreen()) return;
    var stage = nodes['video-stage'],
      request = stage.requestFullscreen || stage.webkitRequestFullscreen,
      sequence = playSequence;
    function fallback() {
      if (!liveActive() || sequence !== playSequence || liveFullscreen()) return;
      stageAnchor = document.createComment('live-stage');
      stage.parentNode.insertBefore(stageAnchor, stage);
      document.body.appendChild(stage);
      stage.classList.add('live-expanded');
      document.body.classList.add('live-fullscreen-open');
      syncFullscreen();
    }
    if (request) {
      try {
        Promise.resolve(request.call(stage))
          .then(function () {
            if (!liveActive() || sequence !== playSequence) {
              exitLiveFullscreen();
              return;
            }
            syncFullscreen();
            if (!liveFullscreen()) fallback();
          })
          .catch(fallback);
      } catch (e) {
        fallback();
      }
    } else fallback();
  }
  function canHideLiveControls() {
    return (
      liveActive() && !nodes.video.paused && !nodes.video.ended && nodes['live-settings-panel'].hidden
    );
  }
  function showLiveControls() {
    var stage = nodes['video-stage'];
    clearTimeout(liveHideTimer);
    stage.classList.remove('live-controls-idle');
    if (!canHideLiveControls()) return;
    liveHideTimer = setTimeout(function () {
      if (canHideLiveControls()) stage.classList.add('live-controls-idle');
    }, 3500);
  }
  function wakeLiveControlsOnKey(event) {
    if (!liveActive() || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey)
      return;
    var stage = nodes['video-stage'],
      focused = stage.contains(document.activeElement);
    if (!focused && !liveFullscreen()) return;
    var code = event.keyCode || event.which,
      key = event.key;
    var navigation =
      [13, 37, 38, 39, 40].indexOf(code) !== -1 ||
      [
        'Enter',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Left',
        'Right',
        'Up',
        'Down',
      ].indexOf(key) !== -1;
    if (!navigation) return;
    var wasIdle = stage.classList.contains('live-controls-idle');
    showLiveControls();
    if (wasIdle) {
      if (!focused) nodes['live-toggle'].focus();
      event.preventDefault();
      event.stopPropagation();
    }
  }
  function syncLiveControls() {
    if (!liveActive()) return;
    var video = nodes.video,
      paused = video.paused,
      muted = video.muted || video.volume === 0;
    nodes['live-toggle-icon'].textContent = paused ? '▶' : 'Ⅱ';
    nodes['live-toggle'].setAttribute('aria-label', paused ? 'Reproduzir' : 'Pausar');
    nodes['live-toggle'].title = paused ? 'Reproduzir' : 'Pausar';
    nodes['live-mute'].setAttribute('aria-pressed', String(muted));
    nodes['live-mute'].setAttribute('aria-label', muted ? 'Ativar som' : 'Silenciar');
    nodes['live-mute'].title = muted ? 'Ativar som' : 'Silenciar';
    nodes['live-volume'].value = muted ? '0' : String(video.volume);
    var height = video.videoHeight;
    nodes['live-quality-label'].textContent =
      height >= 2160 ? '4K' : height >= 1080 ? 'FHD' : height >= 720 ? 'HD' : height > 0 ? 'SD' : '';
    nodes['live-resolution'].textContent =
      height > 0 ? video.videoWidth + ' × ' + height : 'Resolução ainda indisponível';
    var tracks = video.textTracks;
    nodes['live-captions'].hidden = !tracks || !tracks.length;
    var showing = false;
    for (var i = 0; tracks && i < tracks.length; i++) if (tracks[i].mode === 'showing') showing = true;
    nodes['live-captions'].setAttribute('aria-pressed', String(showing));
  }
  function refreshLiveQuality() {
    if (!liveActive()) return;
    var select = nodes['live-quality'],
      levels = (hls && hls.levels) || [];
    select.textContent = '';
    var auto = el('option', 'Automática');
    auto.value = '-1';
    select.appendChild(auto);
    levels.forEach(function (level, i) {
      var option = el(
        'option',
        level.height
          ? level.height +
              'p' +
              (level.bitrate ? ' · ' + Math.round(level.bitrate / 1000) + ' kbps' : '')
          : 'Qualidade ' + (i + 1)
      );
      option.value = String(i);
      select.appendChild(option);
    });
    select.value = hls ? String(hls.manualLevel) : '-1';
    select.disabled = levels.length < 2;
    syncLiveControls();
  }
  function setLiveControls(enabled) {
    resetLiveMonitoring();
    var stage = nodes['video-stage'];
    clearTimeout(liveHideTimer);
    exitLiveFullscreen();
    stage.classList.toggle('live-stage', enabled);
    stage.classList.remove('live-controls-idle', 'live-cover');
    nodes['live-fit'].setAttribute('aria-pressed', 'false');
    nodes['live-controls'].hidden = !enabled;
    nodes.video.controls = !enabled;
    nodes['live-settings-panel'].hidden = true;
    nodes['live-settings'].setAttribute('aria-expanded', 'false');
    nodes['live-quality-label'].textContent = '';
    nodes['live-resolution'].textContent = '';
    if (enabled) {
      renderLiveState('checking');
      refreshLiveQuality();
      syncLiveControls();
      showLiveControls();
    }
  }
  function toggleLivePlayback() {
    if (!liveActive()) return;
    if (retryOnPlay('toggle') || nodes.video.hidden) return;
    var video = nodes.video;
    if (video.paused)
      playVideo(video, function () {
        nodes['player-status'].textContent = 'Não foi possível iniciar a transmissão.';
      });
    else video.pause();
    showLiveControls();
  }
  function jumpToLive() {
    if (!liveActive() || nodes.video.hidden) return;
    var video = nodes.video,
      target = hls && hls.liveSyncPosition;
    if (!Number.isFinite(target) && video.seekable.length)
      target = Math.max(
        video.seekable.start(video.seekable.length - 1),
        video.seekable.end(video.seekable.length - 1) - 1
      );
    if (Number.isFinite(target))
      try {
        video.currentTime = target;
      } catch (e) {}
    if (video.paused) playVideo(video);
    showLiveControls();
  }
  var vodHideTimer = null,
    retryPlayback = null,
    vodSeekEditing = false;
  function vodActive() {
    return !!playingItem && playingItem.kind !== 'live';
  }
  function vodTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
    var n = Math.floor(seconds),
      h = Math.floor(n / 3600),
      m = Math.floor(n / 60) % 60,
      s = n % 60;
    return (h ? h + ':' : '') + ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2);
  }
  function vodCanSeek() {
    return (
      vodActive() &&
      !nodes.video.hidden &&
      Number.isFinite(nodes.video.duration) &&
      nodes.video.duration > 0
    );
  }
  function seekVod(position) {
    if (!vodCanSeek() || !Number.isFinite(position)) return false;
    try {
      nodes.video.currentTime = Math.max(0, Math.min(nodes.video.duration, position));
      return true;
    } catch (e) {
      return false;
    }
  }
  function syncVodControls() {
    if (!vodActive()) return;
    var video = nodes.video,
      seek = vodCanSeek(),
      wanted = !retryPlayback && (vod ? vod.wantsPlayback() : !video.paused),
      muted = video.muted || video.volume === 0;
    nodes['vod-seek'].disabled = !seek;
    nodes['vod-rewind'].disabled = nodes['vod-forward'].disabled = !seek;
    nodes['vod-toggle'].disabled = video.hidden && !retryPlayback;
    nodes['vod-toggle'].textContent = wanted ? 'Ⅱ' : '▶';
    nodes['vod-toggle'].setAttribute('aria-label', wanted ? 'Pausar' : 'Reproduzir');
    nodes['vod-toggle'].title = wanted ? 'Pausar' : 'Reproduzir';
    nodes['vod-seek'].max = seek ? String(Math.max(1, video.duration)) : '1';
    if (!vodSeekEditing)
      nodes['vod-seek'].value = seek ? String(Math.min(video.duration, video.currentTime || 0)) : '0';
    if (!vodSeekEditing) nodes['vod-elapsed'].textContent = vodTime(video.currentTime || 0);
    nodes['vod-duration'].textContent = vodTime(video.duration);
    nodes['vod-mute'].textContent = muted ? 'Sem som' : 'Som';
    nodes['vod-mute'].setAttribute('aria-pressed', String(muted));
    nodes['vod-mute'].setAttribute('aria-label', muted ? 'Ativar som' : 'Silenciar');
    nodes['vod-volume'].value = muted ? '0' : String(video.volume);
    var tracks = video.textTracks,
      showing = false;
    nodes['vod-captions'].hidden = !tracks || !tracks.length;
    for (var i = 0; tracks && i < tracks.length; i++) if (tracks[i].mode === 'showing') showing = true;
    nodes['vod-captions'].setAttribute('aria-pressed', String(showing));
  }
  function showVodControls() {
    var panel = nodes['player-panel'];
    clearTimeout(vodHideTimer);
    panel.classList.remove('vod-idle');
    if (
      vodActive() &&
      !retryPlayback &&
      panel.classList.contains('vod-cinema') &&
      nodes['video-loader'].hidden &&
      !vodSeekEditing &&
      !nodes.video.paused &&
      !nodes.video.ended
    )
      vodHideTimer = setTimeout(function () {
        if (vodActive() && !vodSeekEditing && !nodes.video.paused && !nodes.video.ended)
          panel.classList.add('vod-idle');
      }, 3500);
  }
  function setVodControls(enabled) {
    var panel = nodes['player-panel'];
    vodSeekEditing = false;
    clearTimeout(vodHideTimer);
    panel.classList.remove('vod-idle');
    panel.classList.toggle('vod-cinema', enabled);
    nodes['vod-controls'].hidden = !enabled;
    nodes['vod-fullscreen'].setAttribute('aria-pressed', String(enabled));
    nodes['vod-fullscreen'].setAttribute('aria-label', enabled ? 'Sair da tela cheia' : 'Tela cheia');
    if (enabled) {
      nodes.video.controls = false;
      syncVodControls();
      showVodControls();
    }
  }
  function vodPlayCommand(command) {
    if (!vodActive()) return false;
    if (retryOnPlay(command)) return true;
    if (nodes.video.hidden) return false;
    var video = nodes.video;
    if (command === 'next') {
      if (nodes['vod-next-episode'].hidden) return false;
      nodes['vod-next-episode'].click();
      return true;
    }
    if (command === 'toggle') command = (vod ? vod.wantsPlayback() : !video.paused) ? 'pause' : 'play';
    if (command === 'play') {
      if (vod) vod.requestPlay();
      else playVideo(video);
    } else if (command === 'pause') {
      if (vod) vod.requestPause();
      else video.pause();
    } else if (command === 'forward' || command === 'rewind')
      seekVod(video.currentTime + (command === 'forward' ? 10 : -10));
    else return false;
    syncVodControls();
    showVodControls();
    return true;
  }
  function wakeVodControlsOnKey(event) {
    if (!vodActive() || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    var panel = nodes['player-panel'],
      code = event.keyCode || event.which,
      key = event.key;
    if (
      [13, 37, 38, 39, 40].indexOf(code) === -1 &&
      [
        'Enter',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Left',
        'Right',
        'Up',
        'Down',
      ].indexOf(key) === -1
    )
      return;
    var idle = panel.classList.contains('vod-idle');
    showVodControls();
    if (idle) {
      if (!panel.contains(document.activeElement)) nodes['vod-toggle'].focus();
      event.preventDefault();
      event.stopPropagation();
    }
  }
  function showVideoLoader(visible) {
    nodes['video-loader'].hidden = !visible;
    if (vodActive()) showVodControls();
  }
  function releaseMedia() {
    if (hls) {
      var previous = hls;
      hls = null;
      previous.destroy();
    }
    nodes.video.pause();
    nodes.video.removeAttribute('src');
    nodes.video.load();
    nodes.video.hidden = true;
    if (stopUrl) {
      var url = stopUrl;
      stopUrl = null;
      var stop = new AbortController();
      var timer = setTimeout(function () { stop.abort(); }, 5000);
      return fetch(url, {
        signal: stop.signal,
        method: 'POST',
        mode: 'same-origin',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
        body: '{}',
      }).catch(function () {}).finally(function () { clearTimeout(timer); });
    }
    return Promise.resolve();
  }
  function closePlayer() {
    focusOnLiveStart = false;
    if (playbackRequest) {
      playbackRequest.abort();
      playbackRequest = null;
    }
    showVideoLoader(false);
    showPlaybackArt(null);
    if (playProgress) lastSave = playProgress.close();
    playProgress = null;
    playingItem = null;
    nodes['vod-next-episode'].hidden = true;
    nodes['vod-next-episode'].onclick = null;
    retryPlayback = null;
    setVodControls(false);
    setLiveControls(false);
    syncSelectedChannel();
    nodes['live-programming'].hidden = true;
    nodes['player-favorite'].disabled = true;
    nodes['player-watchlist'].disabled = true;
    nodes['player-feedback'].textContent = '';
    playSequence++;
    if (vod) {
      vod.dispose();
      vod = null;
    }
    nodes['buffer-info'].hidden = true;
    releaseMedia();
    nodes['player-panel'].hidden = true;
    nodes['preview-placeholder'].hidden = document.body.getAttribute('data-layout') !== 'live';
    var source = lastFocus;
    lastFocus = null;
    if (source && document.contains(source) && source.getClientRects().length) source.focus();
    else if (source && library) library.restoreFocus();
    return lastSave;
  }
  function requestPlayback(endpoint) {
    if (playbackRequest) playbackRequest.abort();
    var request = new AbortController();
    playbackRequest = request;
    // The server can spend up to 30 seconds preparing the first HLS playlist.
    var deadline = setTimeout(function () { request.abort(); }, 45000);
    return fetch(endpoint, {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
      body: '{}',
      signal: request.signal,
    })
      .then(playbackResponse)
      .finally(function () {
        clearTimeout(deadline);
        if (playbackRequest === request) playbackRequest = null;
      });
  }
  function playbackResponse(response) {
    if (response.ok) return response.json();
    return response
      .json()
      .catch(function () {
        return {};
      })
      .then(function (body) {
        if (response.status === 404 || response.status === 410) throw Error('unavailable');
        if (response.status === 401) throw Error('session');
        if (response.status === 403) throw Error('origin');
        if (response.status === 415) throw Error('format');
        if (response.status === 429) throw Error('play_rate_limit');
        if (
          [
            'provider_denied',
            'play_destination',
            'play_redirect',
            'play_range',
            'play_busy',
            'play_stream',
            'play_unavailable',
          ].indexOf(body.code) !== -1
        )
          throw Error(body.code);
        throw Error('play');
      });
  }
  function playbackError(error) {
    if (error.message === 'provider_denied')
      return 'A fonte recusou a reprodução deste título. Ele continua na biblioteca; tente novamente mais tarde.';
    if (error.message === 'unavailable')
      return 'Este título não está mais disponível no catálogo. Escolha outro conteúdo.';
    var messages = {
      session: 'Sua sessão expirou. Entre novamente.',
      origin: 'Não foi possível autorizar a reprodução neste aplicativo.',
      play_rate_limit: 'Muitas solicitações. Aguarde um minuto e tente novamente.',
      play_busy: 'Servidor ocupado. Tente novamente em alguns instantes.',
      play_destination: 'O endereço da fonte não está autorizado no servidor.',
      play_redirect: 'Não foi possível acessar o destino da transmissão.',
      play_range: 'A fonte não respondeu corretamente ao intervalo do vídeo.',
      play_stream: 'A fonte não retornou um vídeo válido.',
      play_unavailable: 'A fonte do vídeo está temporariamente indisponível.',
      format: 'Formato de vídeo incompatível com este aparelho.',
    };
    if (Object.prototype.hasOwnProperty.call(messages, error.message)) return messages[error.message];
    return 'Não foi possível iniciar este conteúdo. Confira sua conexão ou tente novamente.';
  }
  var errorArt = {
    network: '/error-network.jpg',
    live: '/error-channel.jpg',
    movies: '/error-movie.jpg',
    series: '/error-episode.jpg',
  };
  function showPlaybackArt(kind) {
    var art = nodes['playback-error-art'];
    art.hidden = !kind || !errorArt[kind];
    nodes['player-status'].hidden = !art.hidden;
    if (!art.hidden) {
      art.src = errorArt[kind];
      art.alt = kind === 'network' ? 'Rede indisponível' :
        kind === 'live' ? 'Canal indisponível' :
        kind === 'series' ? 'Episódio indisponível' : 'Filme indisponível';
    } else {
      art.removeAttribute('src');
      art.alt = '';
    }
  }
  function artForPlaybackError(error) {
    if (error && ['session', 'origin', 'play_rate_limit', 'play_busy', 'provider_denied',
        'play_destination', 'play_redirect', 'play_range', 'unavailable'].indexOf(error.message) !== -1)
      return null;
    if (error && (error.name === 'TypeError' || error.name === 'AbortError' || !navigator.onLine))
      return 'network';
    return playingItem && playingItem.kind;
  }
  function liveFailure(message) {
    if (!liveActive() || nodes['player-panel'].hidden) return;
    focusOnLiveStart = false;
    var focusPlayer = nodes['player-panel'].contains(document.activeElement) ||
      nodes['video-stage'].contains(document.activeElement);
    resetLiveMonitoring();
    renderLiveState('interrupted');
    exitLiveFullscreen();
    if (!nodes.video.hidden) releaseMedia();
    showVideoLoader(false);
    nodes['player-status'].textContent = message;
    showPlaybackArt(playingItem.kind);
    retryPlayback = retryCurrentItem(false);
    syncLiveControls();
    showLiveControls();
    if (focusPlayer) nodes['live-toggle'].focus();
  }
  function retryCurrentItem(fromStart) {
    var sequence = playSequence;
    return function () {
      if (sequence === playSequence && playingItem) play(playingItem, lastFocus, fromStart);
    };
  }
  function retryOnPlay(command) {
    if (!retryPlayback || (command !== 'play' && command !== 'toggle')) return false;
    retryPlayback();
    return true;
  }
  function vodFailure(fromStart) {
    if (retryPlayback) return;
    retryPlayback = retryCurrentItem(fromStart);
    showVideoLoader(false);
    showPlaybackArt(playingItem.kind);
    syncVodControls();
    nodes['vod-toggle'].focus();
  }
  function isNextEpisode(item, next) {
    return item.kind === 'series' && !!next && next.kind === 'series' &&
      typeof next.id === 'string' && next.id !== item.id &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(next.id) &&
      typeof next.title === 'string' && !!next.title &&
      typeof next.seriesTitle === 'string' && !!next.seriesTitle &&
      (!item.seriesTitle || next.seriesTitle === item.seriesTitle) &&
      Number.isInteger(next.season) && Number.isInteger(next.episode) &&
      (!Number.isInteger(item.season) || !Number.isInteger(item.episode) ||
        next.season > item.season || (next.season === item.season && next.episode > item.episode));
  }
  function nextAttempt() {
    var bytes = new Uint8Array(12);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(bytes, function (value) {
      return ('0' + value.toString(16)).slice(-2);
    }).join('');
  }
  function play(item, button, fromStart, previousAttempt, reconnected) {
    var embedded = item.kind === 'live' && document.body.getAttribute('data-layout') === 'live';
    if (embedded && !reconnected && liveActive()) {
      // Returning from the list to the current channel must not reopen the stream.
      if (item.id === playingItem.id && !retryPlayback && !nodes.video.hidden) {
        lastFocus = button;
        focusLivePlayer();
        return;
      }
      lastFocus = null;
    }
    if (!reconnected) closePlayer();
    window.SevenTVUI.dismissDetails(false);
    if (embedded) nodes['player-panel'].removeAttribute('data-focus-scope');
    else nodes['player-panel'].setAttribute('data-focus-scope', '');
    var sequence = ++playSequence,
      playbackFailure = null,
      attempt = previousAttempt || nextAttempt(),
      endpoint = '/api/provider/items/' + encodeURIComponent(item.id) + '/play';
    if (previousAttempt) {
      var output = playbackMode('hls').engine === 'unsupported' ? 'check' : 'tv';
      endpoint += '?mode=' + output + '&attempt=' + attempt;
    }
    lastFocus = button;
    playingItem = item;
    nodes['player-panel'].hidden = false;
    showPlaybackArt(null);
    showVideoLoader(true);
    nodes['preview-placeholder'].hidden = true;
    nodes['player-panel'].scrollTop = 0;
    nodes['player-title'].textContent = item.title;
    nodes['player-status'].textContent = '';
    nodes['player-label'].textContent = item.kind === 'live' ? '' : 'SEVEN TV';
    nodes['live-programming'].hidden = true;
    if (!reconnected) {
      setLiveControls(item.kind === 'live');
      setVodControls(item.kind !== 'live');
      syncSelectedChannel();
      if (embedded && button && document.contains(button) && button.getClientRects().length) {
        button.focus();
        focusOnLiveStart = true;
      } else if (liveActive()) nodes['live-toggle'].focus();
      else nodes['player-panel'].focus();
    }
    requestPlayback(endpoint)
      .then(function (data) {
        if (sequence !== playSequence || nodes['player-panel'].hidden) {
          if (data.stop)
            fetch(data.stop, {
              method: 'POST',
              mode: 'same-origin',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
              body: '{}',
            }).catch(function () {});
          return;
        }
        if (!/^\/api\/provider\/(?:items|streams)\/[a-f0-9-]{36}\/(?:media|index\.m3u8)$/.test(data.url))
          throw Error('source');
        if (data.type === 'mp4' && item.kind !== 'live') data.url += '?attempt=' + attempt;
        updateSavedButtons(
          typeof item.favorite === 'boolean' && favoritePending.has(item.id)
            ? item.favorite
            : !!data.favorite,
          !!data.listed
        );
        nodes['player-favorite'].disabled = favoritePending.has(item.id);
        nodes['player-watchlist'].disabled = false;
        stopUrl = data.stop || null;
        nodes.video.hidden = false;
        syncVodControls();
        var isLive = item.kind === 'live',
          currentHls = null;
        var mode = playbackMode(data.type);
        var useHlsJs = mode.engine === 'mse' || (isLive && !lgWebOS && mode.fallback);
        if (mode.engine === 'unsupported') throw Error('format');
        function attachHls() {
          hls = currentHls = new window.Hls(window.SevenTVVodBuffer.hlsOptions(isLive));
          hls.loadSource(data.url);
          hls.attachMedia(nodes.video);
          if (isLive) {
            hls.on(window.Hls.Events.MANIFEST_PARSED, refreshLiveQuality);
            hls.on(window.Hls.Events.LEVEL_SWITCHED, syncLiveControls);
          }
          hls.on(window.Hls.Events.BUFFER_APPENDED, function () {
            if (sequence === playSequence && vod) vod.loaded();
          });
          hls.on(window.Hls.Events.ERROR, function (event, error) {
            if (!error.fatal || sequence !== playSequence || hls !== currentHls) return;
            if (vod) {
              if (error.type === window.Hls.ErrorTypes.NETWORK_ERROR) vod.recover('network');
              else if (error.type === window.Hls.ErrorTypes.MEDIA_ERROR) vod.recover('media');
              else vod.fail();
            } else if (isLive && error.type === window.Hls.ErrorTypes.NETWORK_ERROR &&
                error.response && error.response.code === 404) {
              onStopped();
            } else liveFailure('A transmissão foi interrompida.');
          });
        }
        function activateCompatibility() {
          if (sequence !== playSequence || currentHls) return;
          nodes.video.removeAttribute('src');
          nodes.video.load();
          attachHls();
        }
        function convertForTV() {
          if (sequence !== playSequence || previousAttempt || isLive) return;
          // Dispose the native player before requesting a new connection.
          play(item, button, fromStart, attempt);
        }
        var lastPhase = '',
          started = false,
          nextEpisode = isNextEpisode(item, data.nextEpisode) ? data.nextEpisode : null;
        function advanceEpisode() {
          if (sequence !== playSequence || !nextEpisode) return;
          var successor = nextEpisode;
          nextEpisode = null;
          // closePlayer saves the current position. Only a real end marks it complete.
          play(successor, button, true);
        }
        if (nextEpisode) {
          var nextButton = nodes['vod-next-episode'];
          nextButton.title = 'Próximo episódio · T' + nextEpisode.season + ' E' + nextEpisode.episode;
          nextButton.setAttribute('aria-label', nextButton.title);
          nextButton.onclick = advanceEpisode;
          nextButton.hidden = false;
        }
        nodes.video.preload = 'auto';
        nodes['buffer-info'].hidden = isLive;
        if (!isLive)
          vod = window.SevenTVVodBuffer.create({
            video: nodes.video,
            direct: mode.engine === 'native',
            startImmediately: mode.startImmediately,
            onFallback: mode.fallback ? activateCompatibility : previousAttempt ? null : convertForTV,
            restorePosition: data.type === 'mp4',
            startPosition: data.type === 'mp4' && !fromStart ? data.resumeAt : 0,
            onState: function (state) {
              if (sequence !== playSequence) return;
              nodes['buffer-info'].textContent = 'Vídeo pré-carregado: ' + Math.floor(state.ahead) + 's';
              syncVodControls();
              if (state.phase === 'gesture' && lastPhase !== 'gesture') {
                showVodControls();
                nodes['vod-toggle'].focus();
              }
              if (state.phase === 'playing') started = true;
              // Native webOS can signal the end through both the timer and the media event.
              if (state.phase === 'ended' && started && nextEpisode && nodes.video.ended &&
                  !nodes.video.error && !playbackFailure && !retryPlayback) {
                advanceEpisode();
                return;
              }
              if (state.phase !== lastPhase) {
                showVideoLoader(['loading', 'buffering', 'recovering'].indexOf(state.phase) !== -1);
              }
              lastPhase = state.phase;
              var messages = {
                loading: '',
                buffering: '',
                recovering: '',
                playing: '',
                paused: '',
                gesture: 'Pressione OK em Reproduzir para começar.',
                ended: 'Reprodução concluída.',
                error: 'Não foi possível iniciar o vídeo. Tente novamente.',
              };
              // Some browsers accept the audio track and silently drop the picture.
              if (!previousAttempt && state.phase === 'playing' && nodes.video.readyState >= 2 &&
                  nodes.video.currentTime >= 0.5 && nodes.video.videoWidth === 0 && nodes.video.videoHeight === 0) {
                convertForTV();
                return;
              }
              if (state.phase === 'error') {
                var code = nodes.video.error && nodes.video.error.code;
                if (!previousAttempt && !playbackFailure && (code === 3 || code === 4) && !nodes.video.currentTime) {
                  convertForTV();
                  return;
                }
                if (!playbackFailure && code === 3)
                  playbackFailure = 'O aparelho não conseguiu decodificar este vídeo.';
                if (!playbackFailure && code === 4) playbackFailure = playbackError(Error('format'));
                vodFailure(fromStart);
              }
              var text = playbackFailure || messages[state.phase] || '';
              if (state.phase === 'playing') showPlaybackArt(null);
              if (nodes['player-status'].textContent !== text) nodes['player-status'].textContent = text;
            },
            reload: function (position, reason) {
              if (sequence !== playSequence) return;
              if (currentHls) {
                if (reason === 'media') currentHls.recoverMediaError();
                else currentHls.startLoad(position);
                return;
              }
              if (data.type === 'mp4') {
                nodes.video.src = data.url;
                nodes.video.load();
                return;
              }
              return requestPlayback(endpoint)
                .then(function (next) {
                  if (!next) return;
                  if (sequence !== playSequence) {
                    if (next.stop)
                      fetch(next.stop, {
                        method: 'POST',
                        mode: 'same-origin',
                        credentials: 'same-origin',
                        headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
                        body: '{}',
                      }).catch(function () {});
                    return;
                  }
                  if (
                    !/^\/api\/provider\/(?:items|streams)\/[a-f0-9-]{36}\/(?:media|index\.m3u8)$/.test(
                      next.url
                    )
                  )
                    throw Error('source');
                  stopUrl = next.stop || null;
                  data.url = next.url;
                  nodes.video.src = next.url;
                  nodes.video.load();
                })
                .catch(function (error) {
                  if (sequence !== playSequence || !vod) return;
                  if (
                    [
                      'provider_denied',
                      'unavailable',
                      'session',
                      'origin',
                      'play_destination',
                      'play_redirect',
                      'play_range',
                      'play_rate_limit',
                      'play_stream',
                    ].indexOf(error.message) !== -1
                  ) {
                    playbackFailure = playbackError(error);
                    vod.fail();
                    nodes['player-status'].textContent = playbackFailure;
                  } else vod.recover('network');
                });
            },
          });
        if (!isLive && data.type === 'mp4')
          playProgress = window.SevenTVProgress.create({
            video: nodes.video,
            page: document,
            canSave: vod.canSavePosition,
            previous: lastSave,
            series: item.kind === 'series',
            send: function (progress) {
              var request = new AbortController();
              var deadline = setTimeout(function () { request.abort(); }, 5000);
              return fetch('/api/provider/items/' + encodeURIComponent(item.id) + '/progress', {
                method: 'POST',
                mode: 'same-origin',
                credentials: 'same-origin',
                keepalive: true,
                headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
                body: JSON.stringify(progress),
                signal: request.signal,
              }).then(function (r) {
                if (!r.ok) throw Error('progress');
              }).finally(function () { clearTimeout(deadline); });
            },
          });
        function onStopped() {
          if (sequence !== playSequence || !isLive) return;
          if (reconnected || data.type !== 'hls') return liveFailure('A transmissão foi interrompida.');
          var retrySequence = ++playSequence;
          resetLiveMonitoring();
          var stopped = releaseMedia();
          showVideoLoader(true);
          stopped.then(function () {
            if (retrySequence === playSequence) play(item, button, false, null, true);
          });
        }
        if (useHlsJs) attachHls();
        else {
          nodes.video.src = data.url;
          nodes.video.load();
        }
        if (isLive) {
          refreshLiveQuality();
          syncLiveControls();
          startLiveMonitoring(data, item, onStopped);
          var canSwitch = mode.fallback && !useHlsJs;
          startLiveVideo(sequence, canSwitch ? activateCompatibility : null, onStopped);
        }
        if (vod) {
          if (document.activeElement === nodes['player-panel']) nodes['vod-toggle'].focus();
          vod.start();
        }
      })
      .catch(function (error) {
        if (sequence !== playSequence) return;
        nodes['player-status'].textContent = playbackError(error);
        if (liveActive()) liveFailure(nodes['player-status'].textContent);
        if (vodActive()) vodFailure(fromStart);
        showPlaybackArt(artForPlaybackError(error));
      });
  }
  function updateSavedButtons(favorite, listed) {
    nodes['player-favorite'].setAttribute('aria-pressed', String(favorite));
    nodes['player-favorite'].textContent = favorite ? '♥ Favoritado' : '♡ Favoritar';
    nodes['player-watchlist'].setAttribute('aria-pressed', String(listed));
    nodes['player-watchlist'].textContent = listed ? '✓ Na Minha Lista' : '＋ Minha Lista';
  }
  function syncChannelFavorite(id, enabled) {
    Array.prototype.forEach.call(
      nodes.results.querySelectorAll('[data-channel-favorite]'),
      function (button) {
        if (button.getAttribute('data-channel-favorite') !== id) return;
        button.setAttribute('aria-pressed', String(enabled));
        button.textContent = enabled ? '♥' : '♡';
      }
    );
    if (playingItem && playingItem.id === id) {
      playingItem.favorite = enabled;
      updateSavedButtons(enabled, nodes['player-watchlist'].getAttribute('aria-pressed') === 'true');
    }
  }
  function toggleChannelFavorite(id, button) {
    if (favoritePending.has(id)) return;
    var enabled = button.getAttribute('aria-pressed') !== 'true';
    favoritePending.add(id);
    button.disabled = true;
    if (playingItem && playingItem.id === id) nodes['player-favorite'].disabled = true;
    fetch('/api/provider/items/' + encodeURIComponent(id) + '/save', {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
      body: JSON.stringify({ collection: 'favorites', enabled: enabled }),
    })
      .then(function (r) {
        if (!r.ok) throw Error('save');
        syncChannelFavorite(id, enabled);
        library.saved('favorites', enabled);
      })
      .catch(function () {
        nodes.status.textContent = 'Não foi possível salvar o favorito. Tente novamente.';
      })
      .then(function () {
        favoritePending.delete(id);
        Array.prototype.forEach.call(
          nodes.results.querySelectorAll('[data-channel-favorite]'),
          function (row) {
            if (row.getAttribute('data-channel-favorite') === id) row.disabled = false;
          }
        );
        if (playingItem && playingItem.id === id) nodes['player-favorite'].disabled = false;
      });
  }
  function saveItem(list, button) {
    if (!playingItem) return;
    if (list === 'favorites' && playingItem.kind === 'live') {
      toggleChannelFavorite(playingItem.id, button);
      return;
    }
    var id = playingItem.id,
      sequence = playSequence,
      enabled = button.getAttribute('aria-pressed') !== 'true';
    button.disabled = true;
    fetch('/api/provider/items/' + encodeURIComponent(id) + '/save', {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
      body: JSON.stringify({ collection: list, enabled: enabled }),
    })
      .then(function (r) {
        if (!r.ok) throw Error('save');
        if (sequence !== playSequence) return;
        var favorite =
            list === 'favorites'
              ? enabled
              : nodes['player-favorite'].getAttribute('aria-pressed') === 'true',
          listed =
            list === 'watchlist'
              ? enabled
              : nodes['player-watchlist'].getAttribute('aria-pressed') === 'true';
        updateSavedButtons(favorite, listed);
        library.saved(list, enabled);
        nodes['player-feedback'].textContent = enabled ? 'Salvo na sua conta.' : 'Removido da lista.';
      })
      .catch(function () {
        if (sequence === playSequence)
          nodes['player-feedback'].textContent = 'Não foi possível salvar. Tente novamente.';
      })
      .then(function () {
        if (sequence === playSequence) button.disabled = false;
      });
  }
  nodes['player-favorite'].onclick = function () {
    saveItem('favorites', nodes['player-favorite']);
  };
  nodes['player-watchlist'].onclick = function () {
    saveItem('watchlist', nodes['player-watchlist']);
  };
  nodes['live-stop'].onclick = closePlayer;
  nodes['vod-stop'].onclick = closePlayer;
  nodes['live-toggle'].onclick = toggleLivePlayback;
  nodes['live-edge'].onclick = jumpToLive;
  nodes['live-mute'].onclick = function () {
    if (!liveActive()) return;
    var wasMuted = nodes.video.muted || nodes.video.volume === 0;
    if (wasMuted && nodes.video.volume === 0) nodes.video.volume = 1;
    nodes.video.muted = !wasMuted;
    syncLiveControls();
  };
  nodes['live-volume'].oninput = function () {
    if (!liveActive()) return;
    nodes.video.volume = Number(nodes['live-volume'].value);
    nodes.video.muted = nodes.video.volume === 0;
    syncLiveControls();
  };
  nodes['live-fit'].onclick = function () {
    var enabled = nodes['video-stage'].classList.toggle('live-cover');
    nodes['live-fit'].setAttribute('aria-pressed', String(enabled));
    nodes['live-fit'].setAttribute('aria-label', enabled ? 'Ajustar à tela' : 'Preencher tela');
  };
  nodes['live-fullscreen'].onclick = toggleLiveFullscreen;
  nodes['live-settings'].onclick = function () {
    var panel = nodes['live-settings-panel'];
    panel.hidden = !panel.hidden;
    nodes['live-settings'].setAttribute('aria-expanded', String(!panel.hidden));
    showLiveControls();
  };
  nodes['live-quality'].onchange = function () {
    if (liveActive() && hls) {
      var level = Number(nodes['live-quality'].value);
      if (Number.isInteger(level) && level >= -1 && level < hls.levels.length) hls.currentLevel = level;
    }
  };
  nodes['live-captions'].onclick = function () {
    if (!liveActive()) return;
    var tracks = nodes.video.textTracks,
      active = false;
    for (var i = 0; i < tracks.length; i++) if (tracks[i].mode === 'showing') active = true;
    for (var j = 0; j < tracks.length; j++) tracks[j].mode = !active && j === 0 ? 'showing' : 'disabled';
    syncLiveControls();
  };
  [
    'play',
    'pause',
    'ended',
    'playing',
    'volumechange',
    'loadedmetadata',
    'resize',
    'loadeddata',
  ].forEach(function (event) {
    nodes.video.addEventListener(event, function () {
      if (liveActive()) {
        syncLiveControls();
        if (event === 'play' || event === 'pause' || event === 'ended' || event === 'playing')
          showLiveControls();
      }
    });
  });
  if (nodes.video.textTracks && nodes.video.textTracks.addEventListener) {
    nodes.video.textTracks.addEventListener('addtrack', syncLiveControls);
    nodes.video.textTracks.addEventListener('change', syncLiveControls);
  }
  (window.PointerEvent ? ['pointermove', 'pointerdown'] : ['mousemove', 'mousedown', 'touchstart'])
    .concat(['focusin', 'focusout', 'keydown'])
    .forEach(function (event) {
      nodes['video-stage'].addEventListener(event, showLiveControls);
    });
  document.addEventListener('keydown', wakeLiveControlsOnKey, true);
  nodes.video.addEventListener('dblclick', function () {
    if (liveActive()) toggleLiveFullscreen();
  });
  document.addEventListener('fullscreenchange', syncFullscreen);
  document.addEventListener('webkitfullscreenchange', syncFullscreen);
  ['waiting', 'playing', 'pause', 'ended', 'error'].forEach(function (event) {
    nodes.video.addEventListener(event, function () {
      if (!liveActive() || nodes.video.hidden) return;
      showVideoLoader(event === 'waiting' && !nodes.video.paused && !retryPlayback);
    });
  });
  nodes.video.addEventListener('playing', function () {
    if (liveActive() && !nodes.video.hidden) {
      nodes['player-status'].textContent = '';
      retryPlayback = null;
      if (focusOnLiveStart) {
        focusOnLiveStart = false;
        if (document.activeElement === lastFocus) focusLivePlayer();
      }
    }
  });
  nodes['vod-toggle'].onclick = function () {
    vodPlayCommand('toggle');
  };
  nodes['vod-rewind'].onclick = function () {
    vodPlayCommand('rewind');
  };
  nodes['vod-forward'].onclick = function () {
    vodPlayCommand('forward');
  };
  nodes['vod-seek'].oninput = function () {
    if (vodCanSeek()) {
      vodSeekEditing = true;
      nodes['vod-elapsed'].textContent = vodTime(Number(nodes['vod-seek'].value));
      showVodControls();
    }
  };
  nodes['vod-seek'].onchange = function () {
    vodSeekEditing = false;
    seekVod(Number(nodes['vod-seek'].value));
    syncVodControls();
    showVodControls();
  };
  nodes['vod-seek'].addEventListener('blur', function () {
    if (vodSeekEditing) {
      vodSeekEditing = false;
      syncVodControls();
      showVodControls();
    }
  });
  nodes['vod-seek'].addEventListener('keydown', function (e) {
    var code = e.keyCode || e.which;
    if (code === 37 || code === 39 || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      vodPlayCommand(code === 37 || e.key === 'ArrowLeft' ? 'rewind' : 'forward');
    }
  });
  nodes['vod-mute'].onclick = function () {
    if (!vodActive()) return;
    var video = nodes.video;
    if (video.volume === 0) {
      video.volume = 1;
      video.muted = false;
    } else video.muted = !video.muted;
    syncVodControls();
    showVodControls();
  };
  nodes['vod-volume'].oninput = function () {
    if (!vodActive()) return;
    nodes.video.volume = Number(nodes['vod-volume'].value);
    nodes.video.muted = nodes.video.volume === 0;
    syncVodControls();
    showVodControls();
  };
  nodes['vod-captions'].onclick = function () {
    if (!vodActive()) return;
    var tracks = nodes.video.textTracks,
      showing = false;
    for (var i = 0; i < tracks.length; i++) if (tracks[i].mode === 'showing') showing = true;
    for (var j = 0; j < tracks.length; j++)
      tracks[j].mode = !showing && j === 0 ? 'showing' : 'disabled';
    syncVodControls();
    showVodControls();
  };
  nodes['vod-fullscreen'].onclick = function () {
    if (!vodActive()) return;
    var enabled = nodes['player-panel'].classList.toggle('vod-cinema');
    nodes['vod-fullscreen'].setAttribute('aria-pressed', String(enabled));
    nodes['vod-fullscreen'].setAttribute('aria-label', enabled ? 'Sair da tela cheia' : 'Tela cheia');
    showVodControls();
  };
  [
    'timeupdate',
    'durationchange',
    'loadedmetadata',
    'volumechange',
    'playing',
    'pause',
    'ended',
    'waiting',
  ].forEach(function (name) {
    nodes.video.addEventListener(name, function () {
      if (vodActive()) {
        syncVodControls();
        if (name === 'playing' || name === 'pause' || name === 'ended' || name === 'waiting')
          showVodControls();
      }
    });
  });
  if (nodes.video.textTracks && nodes.video.textTracks.addEventListener) {
    nodes.video.textTracks.addEventListener('addtrack', syncVodControls);
    nodes.video.textTracks.addEventListener('change', syncVodControls);
  }
  (window.PointerEvent ? ['pointermove', 'pointerdown'] : ['mousemove', 'mousedown', 'touchstart'])
    .concat(['focusin', 'focusout'])
    .forEach(function (name) {
      nodes['player-panel'].addEventListener(name, function () {
        if (vodActive()) showVodControls();
      });
    });
  document.addEventListener('keydown', wakeVodControlsOnKey, true);
  nodes.logout.onclick = function () {
    nodes.logout.disabled = nodes['settings-logout'].disabled = true;
    Promise.resolve(closePlayer())
      .then(function () {
        return fetch('/api/provider/logout', {
          method: 'POST',
          mode: 'same-origin',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
          body: '{}',
        });
      })
      .then(function (response) {
        if (!response.ok && response.status !== 401) throw new Error('logout');
        return window.SevenTVSession && window.SevenTVSession.clear();
      })
      .then(function () {
        location.replace('acesso.html');
      })
      .catch(function () {
        nodes.logout.disabled = nodes['settings-logout'].disabled = false;
        nodes.status.textContent = 'Não foi possível sair. Tente novamente.';
        document.getElementById('settings-feedback').textContent = nodes.status.textContent;
      });
  };
  window.SevenTVRemoteMedia = function (key) {
    if (!playingItem || nodes['player-panel'].hidden) return false;
    var video = nodes.video;
    if (key === 'stop') {
      closePlayer();
      return true;
    }
    if (vodActive()) return vodPlayCommand(key);
    if (retryOnPlay(key)) return true;
    if (video.hidden) return false;
    if (key === 'play') {
      playVideo(video);
      return true;
    }
    if (key === 'pause') {
      video.pause();
      return true;
    }
    if (key === 'toggle') {
      if (video.paused) playVideo(video);
      else video.pause();
      return true;
    }

    return false;
  };
  var library = window.SevenTVLibrary.create({
    nodes: nodes,
    el: el,
    play: play,
    closePlayer: closePlayer,
    beforeHome: function () { return lastSave; },
    current: function () {
      return playingItem;
    },
    favoritePending: favoritePending,
    toggleChannelFavorite: toggleChannelFavorite,
  });
  window.SevenTVClosePlayer = function () {
    if (liveActive() && !nodes['live-settings-panel'].hidden) {
      nodes['live-settings'].click();
      nodes['live-settings'].focus();
      return true;
    }
    if (exitLiveFullscreen()) return true;
    if (liveActive() && document.body.getAttribute('data-layout') === 'live' &&
        nodes['player-panel'].contains(document.activeElement)) {
      focusPlayingChannel();
      return true;
    }
    if (!nodes['player-panel'].hidden) {
      closePlayer();
      return true;
    }
    var preview = document.querySelector('.details-inline');
    if (preview) {
      // The inline preview belongs to the grid, not to a separate history entry.
      if (!preview.contains(document.activeElement)) return library.back();
      library.restoreFocus();
      return true;
    }
    if (window.SevenTVUI.dismissDetails()) return true;
    return library.back();
  };
  window.addEventListener('pagehide', function () {
    library.cancel();
    closePlayer();
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) library.reload();
  });
  document.addEventListener('keydown', function (event) {
    if (!event.defaultPrevented && event.key === 'Escape' && window.SevenTVClosePlayer())
      event.preventDefault();
  });
  library.reload();
})();
