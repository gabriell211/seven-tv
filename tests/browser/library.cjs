'use strict';
const { chromium } = require('playwright-core');
const { parseRange } = require('../../backend/playback/media.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const web = path.join(__dirname, '../../apps/web');
function title(n, kind, name, extra = {}) {
  const id = 'aaaaaaaa-aaaa-4aaa-aaaa-' + String(n).padStart(12, '0');
  return {
    id,
    kind,
    title: name,
    category: 'Destaques',
    artwork: '/api/provider/items/' + id + '/art',
    ...extra,
  };
}
const movie = title(1, 'movies', 'Horizonte'),
  channel = title(2, 'live', 'Canal 7');
const series = title(3, 'series', 'Estação Sul', {
  seriesTitle: 'Estação Sul',
  episodeCount: 2,
  seasonCount: 1,
});
const episode = title(4, 'series', 'Estação Sul S01 E01', {
  seriesTitle: series.title,
  season: 1,
  episode: 1,
});
const second = title(5, 'series', 'Estação Sul S01 E02', { seriesTitle: series.title, season: 1, episode: 2 });
const finale = title(6, 'series', 'Estação Sul S02 E01', { seriesTitle: series.title, season: 2, episode: 1 });
const home = {
  state: 'ready',
  continueWatching: [{ ...second, resumeAt: 8, duration: 12 }],
  movies: [movie],
  series: [series],
  channels: [channel],
  counts: { live: 1, series: 1, movies: 1 },
};
test('TV library, focus, recovery and remote selection on a simulated device', async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.TV_CHROMIUM || undefined,
    args: ['--disable-gpu'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    userAgent: 'webOS Smart-TV',
    viewport: { width: 1280, height: 720 },
  });
  const errors = [],
    plays = [],
    completed = [],
    positions = [],
    queries = [];
  const channels = [channel, ...Array.from({ length: 20 }, (_, i) => title(100 + i, 'live', 'TV ' + (i + 1)))];
  page.on('pageerror', (error) => {
    errors.push(error);
    console.error(error);
  });
  page.setDefaultTimeout(4500);
  let offline = false,
    canPlay = false,
    releasePlay,
    holdEpisode;
  const { execFileSync } = require('node:child_process');
  const clip = execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=160x90:rate=10',
    '-t',
    '12',
    '-an',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libvpx-vp9',
    '-threads',
    '1',
    '-movflags',
    'frag_keyframe+empty_moov',
    '-f',
    'mp4',
    'pipe:1',
  ]);
  await page.route('**/*', async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === '/hls.min.js') return route.fulfill({ body: '', contentType: 'text/javascript' });
    if (/^\/[a-z0-9.-]+\.(css|svg|html|js)$/.test(pathname))
      return route.fulfill({ path: path.join(web, path.basename(pathname)) });
    if (pathname.endsWith('/home')) return route.fulfill({ json: home });
    if (pathname.endsWith('/catalog')) {
      const kind = searchParams.get('kind');
      queries.push(Object.fromEntries(searchParams));
      if (offline) return route.fulfill({ status: 503, json: {} });
      const items = kind === 'live' ? channels : [channel, movie, series].filter((item) => !kind || item.kind === kind);
      return route.fulfill({ json: { items, groups: ['Destaques'], state: 'ready', next: null } });
    }
    if (pathname.endsWith('/info'))
      return route.fulfill({ json: { available: true, synopsis: 'Uma viagem pelo sul do Brasil.' } });
    if (pathname.endsWith('/epg')) {
      const now = Date.now();
      const next = { title: 'Esporte em pauta', start: now + 1800000, end: now + 3600000 };
      const upcoming = [next, ...Array.from({ length: 4 }, (_, i) => ({
        title: 'Sessão de cinema ' + (i + 1), start: next.end + i * 3600000, end: next.end + (i + 1) * 3600000,
      }))];
      return route.fulfill({
        json: {
          available: true,
          current: { title: 'Jornal da noite', start: now - 100000, end: now + 1800000 },
          next,
          ...(pathname.includes(channel.id) ? {} : { upcoming }),
        },
      });
    }
    if (pathname.endsWith('/episodes'))
      return route.fulfill({ json: { items: [episode], seasons: [{ season: 1, count: 1 }] } });
    if (pathname.endsWith('/play')) {
      plays.push(pathname.split('/')[4]);
      if (releasePlay) await releasePlay.promise;
      if (canPlay) {
        const id = plays.at(-1);
        const nextEpisode = id === episode.id ? second : id === second.id ? finale : null;
        return route.fulfill({
          json: { type: 'mp4', url: '/api/provider/items/' + id + '/media', resumeAt: id === second.id ? 8 : 0, nextEpisode },
        });
      }
      return route.fulfill({ status: 502, json: { code: 'play_destination' } });
    }
    if (pathname.endsWith('/media')) {
      if (holdEpisode && pathname.includes(episode.id)) await holdEpisode.promise;
      const range = parseRange(route.request().headers().range, clip.length);
      if (!range) return route.fulfill({ body: clip, contentType: 'video/mp4' });
      return route.fulfill({
        status: 206,
        contentType: 'video/mp4',
        headers: { 'accept-ranges': 'bytes', 'content-range': 'bytes ' + range.start + '-' + range.end + '/' + clip.length },
        body: clip.subarray(range.start, range.end + 1),
      });
    }
    if (pathname.endsWith('/progress')) {
      positions.push({ id: pathname.split('/')[4], ...route.request().postDataJSON() });
      if (route.request().postDataJSON().completed) completed.push(pathname.split('/')[4]);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  const visible = (selector) => page.locator(selector).first().waitFor({ state: 'visible' });
  const key = (code) =>
    page.evaluate(
      (code) =>
        document.dispatchEvent(
          new KeyboardEvent('keydown', { keyCode: code, which: code, bubbles: true, cancelable: true })
        ),
      code
    );
  const click = (selector) => page.locator(selector).first().click();
  const failure = async () => {
    await visible('#player-status:not(:empty)');
    assert.equal(await page.isHidden('#video-loader'), true);
    assert.equal(await page.locator('#player-panel button').filter({ hasText: /Tentar novamente|Fechar/i }).count(), 0);
  };
  const borderless = async () => {
    const frame = await page.evaluate(() => {
      const panel = document.querySelector('#player-panel');
      const stage = document.querySelector('#video-stage');
      return [panel, stage, document.querySelector('#video')].map((el) => {
        const style = getComputedStyle(el);
        return {
          id: el.id, border: style.borderWidth, outline: style.outlineStyle,
          radius: style.borderRadius, shadow: style.boxShadow, padding: style.padding,
          fullWidth: el.clientWidth === panel.clientWidth,
        };
      });
    });
    for (const { id, ...style } of frame) assert.deepEqual(style, {
      border: '0px', outline: 'none', radius: '0px', shadow: 'none', padding: '0px', fullWidth: true,
    }, id);
  };
  const sectionFromHome = async (section) => {
    if (await page.isVisible('#header-home')) {
      assert.equal(await page.isVisible('.primary-menu'), false);
      await click('#header-home');
    }
    await visible('.primary-menu');
    if (section === 'home') return;
    await click(section === 'search' ? '#header-search' : '[data-nav=' + section + ']');
    assert.equal(await page.isVisible('.primary-menu'), false);
    assert.equal(await page.isVisible('#header-home'), true);
  };
  const snap = async (name) => {
    if (process.env.TV_SNAPSHOTS)
      await page.screenshot({ path: path.join(process.env.TV_SNAPSHOTS, name + '.png') });
  };
  await page.goto('https://tv.test/tv.html');
  await visible('.hero-actions');
  await snap('home');
  await click('.hero-arrow.right');
  assert.equal(await page.textContent('.hero-copy h1'), series.title);
  await click('.hero-actions .primary');
  await visible('.episode-row');
  assert.equal(await page.textContent('.details-actions .primary'), 'Reproduzir');
  await key(461);
  await click('#header-search');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'q');
  await page.fill('#q', '  teste  ');
  await page.press('#q', 'Enter');
  await visible('.tv-card');
  assert.equal(queries.at(-1).groupSeries, '1');
  assert.equal(queries.at(-1).query, 'teste');
  assert.equal(await page.locator('.tv-card').count(), 3);
  await snap('search');
  await click('[data-scope=series]');
  await visible('.tv-card');
  assert.equal(queries.at(-1).kind, 'series');
  await click('.tv-card');
  await visible('.episode-row');
  await key(13);
  await failure();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'vod-toggle');
  assert.deepEqual(plays, [episode.id]);
  assert.equal(await page.isHidden('#video-loader'), true);
  await key(461);
  await key(461);
  assert.equal(await page.inputValue('#q'), '');
  await sectionFromHome('movies');
  await visible('.details-inline');
  await snap('movies');
  await click('.tv-card');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Assistir agora');
  await key(13);
  await failure();
  assert.equal(plays.at(-1), movie.id);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'vod-toggle');
  canPlay = true;
  releasePlay = Promise.withResolvers();
  await key(13);
  await visible('#video-loader');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'player-panel');
  assert.equal(await page.isHidden('#vod-stop'), true);
  assert.equal(await page.textContent('#player-status'), '');
  assert.equal(await page.locator('#video-loader').evaluate((node) =>
    getComputedStyle(node, '::after').animationName), 'seven-fill');
  await snap('loading');
  releasePlay.resolve();
  releasePlay = null;
  await page.waitForFunction(() => document.getElementById('video').currentTime > 0.2);
  assert.deepEqual(plays.slice(-2), [movie.id, movie.id]);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'vod-toggle');
  await borderless();
  assert.equal(await page.isHidden('#video-loader'), true);
  assert.equal(await page.isHidden('#vod-next-episode'), true);
  await page.locator('#video').evaluate((v) => v.dispatchEvent(new Event('waiting')));
  await visible('#video-loader');
  assert.equal(await page.textContent('#player-status'), '');
  await page.locator('#video').evaluate((v) => v.dispatchEvent(new Event('playing')));
  assert.equal(await page.isHidden('#video-loader'), true);
  await key(19);
  await page.waitForFunction(() => document.getElementById('video').paused);
  await key(415);
  await page.waitForFunction(() => !document.getElementById('video').paused);
  await key(461);
  assert.equal(await page.isHidden('#player-panel'), true);
  await sectionFromHome('home');
  await click('.home-rail.continue .home-card');
  await page.waitForFunction(() => {
    const v = document.querySelector('#video');
    return !v.paused && v.currentTime > 8.1 && document.querySelector('#video-loader').hidden;
  });
  assert.equal(plays.at(-1), second.id);
  // Simulate a TV that emits waiting and seeked, but no new playing event.
  await page.locator('#video').evaluate((v) => {
    v.addEventListener('playing', (e) => e.stopImmediatePropagation(), { capture: true, once: true });
    v.currentTime = 5;
    v.dispatchEvent(new Event('waiting'));
  });
  await page.waitForFunction(() => {
    const v = document.querySelector('#video');
    return v.currentTime > 5.2 && v.currentTime < 8 && document.querySelector('#video-loader').hidden;
  });
  await key(19);
  await page.waitForFunction(() => document.querySelector('#video').paused);
  await key(39);
  await key(39);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'vod-next-episode');
  assert.match(await page.getAttribute('#vod-next-episode', 'aria-label'), /T2 E1/);
  await snap('next-episode');
  const beforeSkip = plays.length;
  await key(13);
  await page.waitForFunction((name) => {
    const v = document.querySelector('#video');
    return document.querySelector('#player-title').textContent === name && !v.paused && v.currentTime > 0.2;
  }, finale.title);
  assert.deepEqual(plays.slice(beforeSkip), [finale.id]);
  assert.equal(await page.isHidden('#vod-next-episode'), true);
  assert.equal(completed.includes(second.id), false);
  assert.ok(positions.some((p) => p.id === second.id && !p.completed && p.position >= 5 && p.position < 8));
  await key(461);
  await sectionFromHome('series');
  await visible('.episode-row');
  holdEpisode = Promise.withResolvers();
  await click('.details-actions .primary');
  await visible('#vod-next-episode');
  await visible('#video-loader');
  await key(39);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'vod-next-episode');
  await snap('next-buffering');
  await page.evaluate(() => {
    for (const repeat of [false, true])
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaTrackNext', repeat, bubbles: true }));
  });
  holdEpisode.resolve();
  holdEpisode = null;
  await page.waitForFunction((name) => {
    const v = document.querySelector('#video');
    return document.querySelector('#player-title').textContent === name &&
      !v.paused && v.currentTime > 0.2 && v.currentTime < 5;
  }, second.title);
  assert.deepEqual(plays.slice(-2), [episode.id, second.id]);
  assert.equal(completed.includes(episode.id), false);
  assert.equal(positions.some((p) => p.id === episode.id), false);
  const flushed = page.waitForResponse((r) => r.url().endsWith('/' + second.id + '/progress'));
  await key(461);
  await flushed;
  assert.equal(positions.at(-1).id, second.id);
  assert.ok(positions.at(-1).position > 0 && positions.at(-1).position < 5);
  await click('.details-actions .primary');
  await page.waitForFunction(() => document.getElementById('video').currentTime > 0.2);
  assert.equal(plays.at(-1), episode.id);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'vod-toggle');
  await key(13);
  await page.waitForFunction(() => document.getElementById('video').paused);
  await key(13);
  await page.waitForFunction(() => !document.getElementById('video').paused);
  // Real video end events, including a new season and a previously watched successor.
  const beforeAuto = plays.length;
  const finishVideo = () => page.locator('#video').evaluate((v) => { v.playbackRate = 12; });
  for (const successor of [second, finale]) {
    await finishVideo();
    await page.waitForFunction((name) => {
      const v = document.querySelector('#video');
      return document.querySelector('#player-title').textContent === name &&
        !v.paused && v.currentTime > 0 && v.currentTime < 5;
    }, successor.title);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'vod-toggle');
  }
  await finishVideo();
  await page.waitForFunction(() => document.querySelector('#video').ended);
  assert.deepEqual(plays.slice(beforeAuto), [second.id, finale.id]);
  assert.deepEqual([...new Set(completed)].slice(0, 2), [episode.id, second.id]);
  await key(461);
  canPlay = false;
  await click('#vod-list');
  await sectionFromHome('live');
  await visible('.channel-card');
  await snap('live');
  canPlay = true;
  const selected = page.locator('.channel-card').nth(13);
  await selected.focus();
  const scroll = () => page.locator('.catalog-feed').evaluate(node => node.scrollTop);
  const beforePlaying = await scroll();
  assert.ok(beforePlaying > 0);
  await key(13);
  await page.waitForFunction(() => document.getElementById('video').currentTime > 0.2);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'live-toggle');
  assert.equal(plays.at(-1), channels[13].id);
  await visible('#live-programming');
  await borderless();
  assert.equal(await page.isHidden('#vod-next-episode'), true);
  assert.match(await page.textContent('#live-programming'), /Jornal da noite/);
  assert.equal(await page.locator('.guide-row').count(), 6);
  assert.deepEqual(await page.locator('.guide-label').allTextContents(), ['Agora', 'A seguir']);
  assert.equal(await page.locator('.guide-row[aria-current=time] progress').count(), 1);
  assert.ok(await page.locator('.guide-row progress').evaluate(p => p.value > 0 && p.value < p.max));
  assert.ok(await page.locator('.guide-row').nth(1).evaluate(row =>
    row.getBoundingClientRect().bottom <= document.getElementById('player-panel').getBoundingClientRect().bottom + 1));
  assert.equal(await page.isVisible('.channel-live-badge'), false);
  await snap('live-playing');
  const connected = plays.length;
  await key(461);
  assert.ok(await selected.evaluate(node => node === document.activeElement));
  assert.equal(await scroll(), beforePlaying);
  await key(13);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'live-toggle');
  assert.equal(plays.length, connected);
  for (let i = 0; i < 6; i++) await key(40);
  assert.match(await page.textContent('.guide-row:focus'), /Sessão de cinema 4/);
  assert.ok(await page.locator('#live-programming').evaluate(list => list.scrollTop > 0));
  assert.equal(await page.locator('#player-panel').evaluate(panel => panel.scrollTop), 0);
  await snap('guide');
  await key(461);
  assert.ok(await selected.evaluate(node => node === document.activeElement));
  assert.equal(await page.locator('#player-panel').evaluate(panel => panel.scrollTop), 0);
  assert.equal(await page.locator('#live-programming').evaluate(list => list.scrollTop), 0);
  await key(13);
  await click('#live-fullscreen');
  await page.waitForFunction(() => document.fullscreenElement || document.querySelector('.live-expanded'));
  await key(461);
  await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('.live-expanded'));
  await visible('.channel-card:focus');
  assert.ok(await selected.evaluate(node => node === document.activeElement));
  assert.equal(await scroll(), beforePlaying);
  assert.equal(await page.isVisible('#video'), true);
  assert.equal(await page.evaluate(() => document.getElementById('video').paused), false);
  const playCount = plays.length;
  await click('#live-grid');
  await click('#category-list button:nth-child(2)');
  await visible('.channel-card');
  assert.equal(await page.isVisible('#video'), true);
  assert.equal(await page.evaluate(() => document.getElementById('video').paused), false);
  assert.equal(plays.length, playCount);
  await snap('live-grid');
  await click('#live-list');
  await key(461);
  canPlay = false;
  await click('.channel-card');
  await failure();
  assert.ok(await page.locator('.channel-card:focus').count());
  await snap('live-error');
  const count = queries.length;
  await key(13);
  await failure();
  assert.equal(count, queries.length);
  assert.deepEqual(plays.slice(-2), [channel.id, channel.id]);
  canPlay = true;
  await click('#live-toggle');
  await page.waitForFunction(() => document.getElementById('video').currentTime > 0.2);
  await visible('#live-programming');
  assert.equal(await page.locator('.guide-row').count(), 2);
  assert.equal(await page.textContent('#player-status'), '');
  await key(461);
  assert.equal(await page.isVisible('#video'), true);
  assert.ok(await page.locator('.channel-card:focus').count());
  await key(461);
  assert.equal(await page.isHidden('#player-panel'), true);
  assert.ok(await page.locator('.channel-card:focus').count());
  offline = true;
  await sectionFromHome('series');
  await visible('#library-retry');
  offline = false;
  await click('#library-retry');
  await visible('.tv-card');
  await page.reload();
  await visible('.hero-actions');
  await sectionFromHome('series');
  await visible('.episode-row');
  assert.equal(await page.getAttribute('body', 'data-vod-mode'), 'list');
  await sectionFromHome('settings');
  await click('#settings-reset');
  await sectionFromHome('movies');
  await visible('.tv-card');
  assert.equal(await page.getAttribute('body', 'data-vod-mode'), 'grid');
  await page.setViewportSize({ width: 390, height: 844 });
  for (const section of ['movies', 'home', 'live', 'settings', 'search']) {
    await sectionFromHome(section);
    if (['movies', 'live'].includes(section)) await visible('.tv-card');
    await snap('mobile-' + section);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      section + ' overflows'
    );
  }
  assert.deepEqual(errors, []);
});

test('first login hides misleading zeros, recovers a missed poll and fills the gallery without another login', async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.TV_CHROMIUM || undefined,
    args: ['--disable-gpu'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({userAgent:'webOS Smart-TV',viewport:{width:1280,height:720}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let polls = 0, homes = 0;
  page.setDefaultTimeout(10000);
  await page.route('**/*', async route => {
    const {pathname} = new URL(route.request().url());
    if (pathname === '/hls.min.js') return route.fulfill({body:'',contentType:'text/javascript'});
    if (/^\/[a-z0-9.-]+\.(css|svg|html|js)$/.test(pathname))
      return route.fulfill({path:path.join(web,path.basename(pathname))});
    if (pathname.endsWith('/home')) {
      homes++;
      if (homes === 1) return route.fulfill({json:{
        state:'loading',total:0,counts:{live:0,movies:0,series:0},movies:[],channels:[],series:[],
      }});
      if (homes === 2) return route.fulfill({json:{
        ...home,state:'loading',total:500,series:[],counts:{movies:39,live:461,series:0},
      }});
      return route.fulfill({json:{...home,total:428206,counts:{movies:22316,live:461,series:10359}}});
    }
    if (pathname.endsWith('/me')) {
      polls++;
      if (polls === 1) return route.fulfill({status:503,json:{}});
      return route.fulfill({json:polls===2?{state:'loading',total:500}:{state:'ready',total:428206}});
    }
    return route.fulfill({status:404,body:''});
  });
  await page.goto('https://tv.test/tv.html');
  await page.waitForSelector('.first-library-progress');
  assert.equal(await page.locator('.primary-menu small:visible').count(),0);
  await page.waitForSelector('.first-library-note');
  assert.equal(await page.isVisible('#library-retry'),false);
  assert.equal(await page.isVisible('[data-nav=series] small'),false);
  assert.equal(await page.textContent('[data-nav=live] small'),'461');
  const card = page.locator('[data-home-id="'+movie.id+'"]');
  await card.focus();
  if(process.env.TV_SNAPSHOTS)await page.screenshot({path:path.join(process.env.TV_SNAPSHOTS,'first-library.png')});
  await page.waitForSelector('[data-nav=series] small:visible');
  assert.equal((await page.textContent('[data-nav=series] small')).replace(/\D/g,''),'10359');
  assert.equal(await page.isVisible('.first-library-note'),false);
  assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('data-home-id')),movie.id);
  assert.equal(homes,3);
  assert.equal(polls,3);
  assert.deepEqual(errors,[]);
});
