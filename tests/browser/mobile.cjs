'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');

const origin = 'https://tv.example.test';
const assets = path.resolve(__dirname, '../../platforms/android/mobile/src/main/assets');
const web = path.resolve(__dirname, '../../apps/web');
const shared = new Set(['seven-logo.svg', 'video-loader.css', 'water.svg', 'tv-session.js', 'tv-library.js']);
const stream = '/api/provider/streams/aaaaaaaa-aaaa-4aaa-aaaa-000000000010';
const itemPath = (item) => '/api/provider/items/' + item.id;
const card = (item) => '[data-id="' + item.id + '"]';

function title(number, kind, name, extra = {}) {
  const id = 'aaaaaaaa-aaaa-4aaa-aaaa-' + String(number).padStart(12, '0');
  return { id, kind, title: name, category: 'Destaques', artwork: null, ...extra };
}
const movie = title(1, 'movies', 'O amanhã depois daquela longa viagem de verão (2025)');
const channel = title(2, 'live', 'Canal 7 HD');
const series = title(3, 'series', 'Estação Sul', {
  seriesTitle: 'Estação Sul', episodeCount: 3, seasonCount: 1,
});
const episodes = [1, 2, 3].map((episode) =>
  title(3 + episode, 'series', 'Estação Sul S01 E0' + episode, {
    seriesTitle: series.title, season: 1, episode,
  })
);
const [, second, third] = episodes;

test('Android phone signs in, resumes one episode per series, advances and releases live HLS', async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.TV_CHROMIUM || undefined,
    args: ['--disable-gpu'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/124.0 SevenTV Android',
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(6000);
  const errors = [], logins = [], writes = [], stops = [];
  let recent = { ...second, resumeAt: 75, duration: 1800 };
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.playCommands = [];
    window.SevenNative = {
      postMessage(raw) {
        const command = JSON.parse(raw);
        if (command.op === 'play') window.playCommands.push(command);
      },
    };
  });
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      errors.push('Unexpected origin: ' + url.origin);
      return route.abort();
    }
    const pathname = url.pathname;
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (/^\/mobile\/[\w.-]+\.(?:html|css|js|svg)$/.test(pathname)) {
      const name = path.basename(pathname);
      return route.fulfill({ path: path.join(shared.has(name) ? web : assets, name) });
    }
    if (pathname === '/api/auth/readiness')
      return json({
        loginEnabled: true, providerLoginEnabled: true,
        providerSources: [{ id: 'infinity222', label: 'Infinity 222' }],
      });
    if (pathname === '/api/provider/login' && request.method() === 'POST') {
      const { username, password, source } = request.postDataJSON();
      logins.push({ username, password, source });
      return route.fulfill({
        json: { ok: true, redirect: '/tv.html' },
        headers: { 'set-cookie': '__Host-seven_tv_provider=' + 'a'.repeat(64) + '; Path=/; Secure; HttpOnly; SameSite=Strict' },
      });
    }
    if (!(await request.headerValue('cookie'))?.includes('__Host-seven_tv_provider=')) return json({}, 401);
    if (pathname === '/api/provider/me') return json({ state: 'ready', total: 5 });
    if (pathname === '/api/provider/home')
      return json({
        state: 'ready', total: 5, counts: { movies: 1, series: 1, live: 1 },
        channels: [channel], movies: [movie], series: [series], continueWatching: [recent],
      });
    if (pathname.endsWith('/episodes'))
      return json({ items: episodes, next: null, seasons: [{ season: 1, count: 3 }] });
    if (pathname.endsWith('/info') || pathname.endsWith('/epg')) return json({ available: false });
    if (request.method() === 'POST') {
      if (pathname === itemPath(channel) + '/play')
        return json({ title: channel.title, type: 'hls', url: stream + '/index.m3u8', stop: stream + '/stop' });
      if (pathname === stream + '/stop') {
        stops.push(pathname);
        return json({ ok: true });
      }
      const episode = episodes.find((item) => pathname.startsWith(itemPath(item) + '/'));
      if (episode && pathname.endsWith('/play'))
        return json({
          title: episode.title, type: 'mp4', url: itemPath(episode) + '/media',
          resumeAt: recent.id === episode.id ? recent.resumeAt : 0,
          nextEpisode: episodes[episode.episode] || null,
        });
      if (pathname.endsWith('/progress')) {
        const body = request.postDataJSON();
        writes.push({ id: pathname.split('/')[4], ...body });
        if (!episode) return json({}, 422);
        recent = { ...episode, resumeAt: body.position, duration: body.duration };
        return json({ ok: true });
      }
    }
    return json({}, 404);
  });

  async function checkWidth() {
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.equal(widths[1], page.viewportSize().width, 'Mobile viewport must use device width');
    assert.ok(widths[0] <= widths[1], 'Horizontal overflow: ' + widths.join(' > '));
  }
  async function play(index, item, url, resumeAt, hasNext) {
    await page.waitForFunction((i) => window.playCommands.length > i, index);
    const command = await page.evaluate((i) => window.playCommands[i], index);
    assert.ok(Number.isInteger(command.token));
    assert.equal(command.title, item.title);
    assert.equal(command.url.split('?')[0], url);
    assert.equal(command.live, item.kind === 'live');
    assert.equal(command.resumeAt, resumeAt);
    assert.equal(command.hasNext, hasNext);
    return (type, position, duration = 1800) =>
      page.evaluate((args) => window.SevenPlayer.event(...args), [command.token, type, position, duration]);
  }

  await page.goto(origin + '/mobile/index.html');
  await page.getByText('Principal', { exact: true }).waitFor();
  await checkWidth();
  await page.getByText('Infinity 222', { exact: true }).tap();
  await page.fill('#username', 'test-viewer');
  await page.fill('#password', 'test-only');
  await page.getByRole('button', { name: 'Entrar', exact: true }).tap();
  await page.locator('#continue ' + card(second)).waitFor();
  assert.deepEqual(logins, [{ username: 'test-viewer', password: 'test-only', source: 'infinity222' }]);
  for (const item of [movie, series, channel]) await page.locator(card(item)).first().waitFor();
  for (const [width, height] of [[320, 640], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await checkWidth();
  }

  await page.locator('#continue ' + card(second)).tap();
  const ep2 = await play(0, second, itemPath(second) + '/media', 75, true);
  await ep2('progress', 90);
  await ep2('next', 90);
  const ep3 = await play(1, third, itemPath(third) + '/media', 0, false);
  await ep3('progress', 300);
  await ep2('close', 91); // A late callback must not replace the current episode.
  await ep3('close', 300);
  await page.locator('#continue ' + card(third)).waitFor();
  assert.equal(await page.locator('#continue [data-id]').count(), 1);
  assert.deepEqual(writes.at(-1), { id: third.id, position: 300, duration: 1800, completed: false });
  assert.ok(!writes.some((write) => write.id === second.id && (write.completed || write.position === 91)));
  await checkWidth();

  await page.locator(card(channel)).first().tap();
  const live = await play(2, channel, stream + '/index.m3u8', 0, false);
  const [stopped] = await Promise.all([
    page.waitForResponse(origin + stream + '/stop'),
    live('close', 0, 0),
  ]);
  assert.equal(stopped.status(), 200);
  assert.deepEqual(stops, [stream + '/stop']);
  assert.ok(!writes.some((write) => write.id === channel.id));
  assert.deepEqual(errors, []);
});
