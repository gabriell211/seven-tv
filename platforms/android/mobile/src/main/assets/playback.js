'use strict';

function createPlayback({ send, api, refresh, notify, onOpen }) {
  const overlay = document.querySelector('#opening');
  const failure = document.querySelector('#failure');
  const wave = overlay.querySelector('.video-loader');
  const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  const playlist = /^\/api\/provider\/streams\/([a-f0-9-]{36})\/index\.m3u8$/;
  let current = null;
  let sequence = 0;
  let writes = Promise.resolve();
  let releasing = Promise.resolve();
  let pendingPlay = Promise.resolve();

  function release(data) {
    const match = playlist.exec(data?.url);
    if (!match || !id.test(match[1])) return;
    const path = '/api/provider/streams/' + match[1] + '/stop';
    if (data.stop === path) {
      releasing = api(path, {}, 6000).catch(() => {});
    }
  }

  function nextEpisode(item, next) {
    if (
      item.kind !== 'series' ||
      !next ||
      next.kind !== 'series' ||
      !id.test(next.id) ||
      next.id === item.id ||
      !next.title ||
      !next.seriesTitle ||
      (item.seriesTitle && next.seriesTitle !== item.seriesTitle) ||
      !Number.isInteger(next.season) ||
      !Number.isInteger(next.episode)
    )
      return null;
    if (
      Number.isInteger(item.season) &&
      Number.isInteger(item.episode) &&
      (next.season < item.season || (next.season === item.season && next.episode <= item.episode))
    )
      return null;
    return next;
  }

  function write(session, position, duration, completed) {
    if (
      !session.direct ||
      !Number.isFinite(position) ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > 172800 ||
      position < 0 ||
      position > duration + 1 ||
      (!completed && position === 0)
    )
      return;
    const data = { position: Math.min(position, duration), duration, completed };
    const key = JSON.stringify(data);
    if (session.last === key) return;
    session.last = key;
    // Preserve the order of the old episode's last write and the new one's first write.
    writes = writes
      .then(() => api(session.path + '/progress', data, 6000))
      .catch(() => {
        if (session.last === key) session.last = null;
        notify('Não foi possível salvar o progresso.');
      });
  }

  function close() {
    if (!current) return false;
    release(current.media);
    current = null;
    overlay.hidden = true;
    failure.hidden = true;
    failure.querySelector('#failure-art').hidden = true;
    document.body.classList.remove('playing');
    document.querySelector('#app').inert = false;
    const atClose = sequence;
    writes.then(() => {
      if (sequence === atClose) refresh();
    });
    return true;
  }

  function fail(session, error) {
    if (current !== session) return;
    release(session.media);
    session.media = null;
    wave.hidden = true;
    failure.hidden = false;
    const code = error?.code;
    const restricted = code === 'provider_denied' || code === 'play_busy' ||
      [401, 403, 429].includes(error?.status);
    const network = !restricted && (error instanceof TypeError || error?.name === 'AbortError' ||
      error?.network === true || !navigator.onLine);
    const kind = network ? 'network' : session.item.kind === 'live' ? 'channel' :
      session.item.kind === 'series' ? 'episode' : 'movie';
    const art = failure.querySelector('#failure-art');
    art.hidden = restricted;
    if (!restricted) {
      art.src = 'error-' + kind + '.jpg';
      art.alt = kind === 'network' ? 'Rede indisponível' : kind === 'channel' ?
        'Canal indisponível' : kind === 'episode' ? 'Episódio indisponível' : 'Filme indisponível';
    }
    failure.querySelector('h2').hidden = !restricted;
    failure.querySelector('p').textContent =
      code === 'provider_denied'
        ? 'Este título está indisponível na fonte selecionada.'
        : code === 'play_busy' || error?.status === 429
          ? 'A transmissão está ocupada. Aguarde um instante.'
          : restricted ? 'Entre novamente ou tente mais tarde.' : '';
    failure.querySelector('button').onclick = () => play(session.item, session.fromStart);
  }

  async function play(item, fromStart = false, retryAttempt = null) {
    if (!id.test(item?.id)) return notify('Título indisponível.');
    if (current) release(current.media);
    const session = (current = {
      token: ++sequence,
      item,
      fromStart,
      path: '/api/provider/items/' + item.id,
      attempt:
        retryAttempt ||
        Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join(
          ''
        ),
    });
    onOpen();
    document.querySelector('#app').inert = true;
    document.body.classList.add('playing');
    overlay.hidden = wave.hidden = false;
    failure.hidden = true;
    failure.querySelector('#failure-art').hidden = true;
    overlay.querySelector('.close').focus({ preventScroll: true });
    // Reopening a title can reuse its HLS job. Finish stale requests and stops first.
    pendingPlay = pendingPlay.then(() => start(session, retryAttempt));
    return pendingPlay;
  }

  async function start(session, retryAttempt) {
    const { item, fromStart } = session;
    try {
      await releasing;
      if (current !== session) return;
      const suffix = retryAttempt ? '?mode=tv&attempt=' + retryAttempt : '';
      const data = await api(session.path + '/play' + suffix, {}, retryAttempt ? 75000 : 50000);
      if (current !== session) {
        release(data);
        return;
      }
      session.media = data;
      const live = item.kind === 'live';
      const direct = data.type === 'mp4' && data.url === session.path + '/media';
      const hls = playlist.exec(data.url);
      if (!direct && !(data.type === 'hls' && hls && id.test(hls[1]))) throw Error('media');
      session.direct = direct && !live;
      session.next = nextEpisode(item, data.nextEpisode);
      session.fallback = session.direct && !retryAttempt && !(data.resumeAt > 0 && !fromStart);
      send({
        op: 'play',
        token: session.token,
        live,
        hasNext: !!session.next,
        title: String(item.title).slice(0, 300),
        url: data.url + (session.direct ? '?attempt=' + session.attempt : ''),
        resumeAt: session.direct && !fromStart && Number.isFinite(data.resumeAt) ? data.resumeAt : 0,
      });
    } catch (error) {
      fail(session, error);
    }
  }

  function event(token, type, position, duration) {
    const session = current;
    if (!session || token !== session.token || !session.media) return;
    write(session, position, duration, type === 'ended');
    if (type === 'progress') return;
    if (type === 'error' || type === 'network') {
      if (type === 'error' && session.fallback && !position && !session.last) return play(session.item, true, session.attempt);
      return fail(session, type === 'network' ? { network: true } : null);
    }
    if ((type === 'next' || type === 'ended') && session.next) return play(session.next);
    close();
  }

  overlay.querySelector('.close').onclick = close;
  return { play, event, close };
}
