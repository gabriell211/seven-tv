'use strict';
const { chromium } = require('playwright-core');
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { Readable } = require('node:stream');
const { createProviderHandler } = require('../../backend/provider/handler.cjs');
const { createProviderHls } = require('../../backend/provider/hls.cjs');
const { ProviderError } = require('../../backend/provider/network.cjs');
const { parseRange } = require('../../backend/playback/media.cjs');
const web = path.resolve(__dirname, '../../apps/web');
const movie = {
  id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  title: 'Teste de reprodução',
  kind: 'movies',
  extension: 'mp4',
  category: 'Filmes',
};

async function playerFixture(t, dir, item, network, liveAlternate) {
  const live = item.kind === 'live';
  const calls = { attempts: 0, starts: 0, stopped: 0 };
  const hls = createProviderHls({ network, liveAlternate, directory: dir, freeSpace: async () => 12 * 1024 ** 3 });
  const account = { id: 'test', sessionId: 'first', generation: 'data', state: 'ready', total: 1 };
  const store = {
    find: async () => account,
    item: async () => ({ ...item, url: 'https://private.test/' + item.kind }),
    home: async () => ({
      movies: live ? [] : [item],
      series: [],
      channels: live ? [item] : [],
      state: 'ready',
      counts: { movies: live ? 0 : 1, series: 0, live: live ? 1 : 0 },
    }),
    list: async () => ({ items: [item], next: null }),
    categoryCounts: async () => ({ groups: [{ category: item.category, count: 1 }] }),
    groups: async () => [item.category],
    progress: async () => {},
  };
  let handle;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname.endsWith('/play') && url.searchParams.get('mode') === 'tv') calls.attempts++;
      if (url.pathname.endsWith('/stop')) calls.stopped++;
      return handle(req, res);
    }
    const name = path.basename(url.pathname);
    const mime = {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.svg': 'image/svg+xml',
    }[path.extname(name)];
    try {
      if (!mime) throw Error();
      const bytes = await fs.readFile(
        name === 'hls.min.js'
          ? require.resolve('../../backend/node_modules/hls.js/dist/hls.min.js')
          : path.join(web, name)
      );
      res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' }).end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  handle = createProviderHandler({
    origin,
    store,
    network,
    hls: {
      ...hls,
      start: async (...args) => {
        calls.starts++;
        return hls.start(...args);
      },
    },
  });
  const browser = await chromium.launch({
    executablePath: process.env.TV_CHROMIUM || undefined,
    args: ['--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  });
  t.after(async () => {
    await browser.close();
    await hls.close();
    server.closeAllConnections();
    server.close();
  });
  const page = await browser.newPage({ userAgent: 'webOS Smart-TV', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  return { page, origin, errors, calls };
}

test('TV retries incompatible MP4 as HLS once and never transcodes an upstream denial', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'seven-player-'));
  const file = path.join(dir, 'sample.mp4');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440',
    '-t',
    '6',
    '-c:v',
    'mpeg4',
    '-q:v',
    '4',
    '-c:a',
    'aac',
    '-ac',
    '6',
    file,
  ]);
  const clip = await fs.readFile(file);
  let denied = false,
    opens = 0;
  const network = {
    open: async (_, options) => {
      opens++;
      if (denied) throw new ProviderError('denied', 403);
      const range = parseRange(options.range, clip.length);
      const stream = Readable.from([range ? clip.subarray(range.start, range.end + 1) : clip]);
      stream.statusCode = range ? 206 : 200;
      stream.headers = {
        'content-type': 'video/mp4',
        'accept-ranges': 'bytes',
        'content-length': String(range ? range.end - range.start + 1 : clip.length),
      };
      if (range)
        stream.headers['content-range'] = 'bytes ' + range.start + '-' + range.end + '/' + clip.length;
      return stream;
    },
  };
  const { page, origin, errors, calls } = await playerFixture(t, dir, movie, network);
  // Exercise a TV with MediaSource but no built-in HLS demuxer.
  await page.addInitScript(() => {
    const native = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (t) {
      return /mpegurl/i.test(t) ? '' : native.call(this, t);
    };
  });
  await page.goto(origin + '/tv.html');
  await page.click('[data-nav=movies]');
  await page.locator('.tv-card').first().click();
  await page.keyboard.press('Enter');
  try {
    await page.waitForFunction(
      () => {
        const v = document.querySelector('video');
        return v.currentTime > 0.5 && v.videoWidth > 0 && v.getVideoPlaybackQuality().totalVideoFrames > 0;
      },
      null,
      { timeout: 20000 }
    );
  } catch (e) {
    console.log({
      calls,
      opens,
      errors,
      media: await page.evaluate(() => {
        const v = document.querySelector('video');
        return [
          v.error?.code,
          v.videoWidth,
          v.currentTime,
          v.readyState,
          v.paused,
          v.duration,
          v.buffered.length && [v.buffered.start(0), v.buffered.end(0)],
          document.querySelector('#player-status').textContent,
        ];
      }),
    });
    throw e;
  }
  assert.equal(calls.attempts, 1);
  assert.equal(calls.starts, 1);
  const stopping = page.waitForResponse((r) => r.url().endsWith('/stop'));
  await page.keyboard.press('Escape');
  await stopping;
  assert.equal(calls.stopped, 1);
  denied = true;
  const before = opens;
  await page.locator('.tv-card').first().click();
  await page.keyboard.press('Enter');
  await page.locator('#player-status:not(:empty)').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'vod-toggle');
  assert.match(await page.textContent('#player-status'), /fonte recusou/i);
  assert.equal(calls.attempts, 2);
  assert.equal(calls.starts, 1);
  assert.equal(opens, before + 1);
  assert.deepEqual(errors, []);
});

test('webOS recovers a missing rendition and a native failure in one HLS session', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'seven-live-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const clip = execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '32', '-c:v', 'libx264',
    '-preset', 'ultrafast', '-threads', '1', '-g', '48', '-c:a', 'aac',
    '-f', 'mpegts', 'pipe:1',
  ], { maxBuffer: 16 * 1024 * 1024 });
  const opened = [];
  const channel = { ...movie, kind: 'live', title: 'Canal 7 HD', category: 'Canais', extension: 'ts' };
  const { page, origin, errors, calls } = await playerFixture(t, dir, channel, {
    open: async (url) => {
      opened.push(url);
      if (url.endsWith('/live')) throw new ProviderError('denied', 404);
      return Object.assign(Readable.from([clip]), { statusCode: 200 });
    },
  }, async () => 'https://private.test/alternative');
  await page.addInitScript(() => {
    const native = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (type) {
      return /mpegurl/i.test(type) ? 'maybe' : native.call(this, type);
    };
  });
  let nativeLoads = 0;
  await page.route('**/index.m3u8', (route) => {
    if (route.request().resourceType() === 'media') {
      nativeLoads++;
      return route.fulfill({ status: 415 });
    }
    return route.continue();
  });
  await page.goto(origin + '/tv.html');
  await page.click('[data-nav=live]');
  await page.locator('.channel-card').first().click();
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    return v.currentSrc.startsWith('blob:') && v.videoWidth === 320 &&
      v.currentTime > 0.5 && v.getVideoPlaybackQuality().totalVideoFrames > 0 &&
      (v.webkitAudioDecodedByteCount === undefined || v.webkitAudioDecodedByteCount > 0);
  }, null, { timeout: 30000 });
  assert.ok(nativeLoads > 0);
  assert.equal(calls.starts, 1);
  assert.deepEqual(opened, ['https://private.test/live', 'https://private.test/alternative']);
  assert.equal(await page.locator('#vod-retry, #close-player').count(), 0);
  assert.equal(await page.isVisible('#video-loader'), false);
  // Simulate a lost server job. The current player must stay full-screen while it reconnects.
  await page.click('#live-fullscreen');
  const expanded = () => document.fullscreenElement || document.querySelector('.live-expanded');
  await page.waitForFunction(expanded);
  await page.route('**/status', (route) => route.fulfill({ status: 404, json: { state: 'unavailable' } }), { times: 1 });
  await page.waitForResponse((r) => r.url().endsWith('/stop'));
  await page.waitForResponse((r) => r.url().endsWith('/play'));
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    return v.currentTime > 0.5 && v.videoWidth === 320 && !v.paused;
  }, null, { timeout: 20000 });
  assert.ok(await page.evaluate(() => !!(document.fullscreenElement || document.querySelector('.live-expanded'))));
  assert.equal(calls.starts, 2);
  assert.equal(calls.stopped, 1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('.live-expanded'));
  await page.locator('.channel-card:focus').waitFor();
  assert.equal(calls.stopped, 1);
  assert.equal(await page.evaluate(() => document.querySelector('video').paused), false);
  const stopping = page.waitForResponse((r) => r.url().endsWith('/stop'));
  await page.keyboard.press('Escape');
  await stopping;
  assert.equal(await page.isHidden('#player-panel'), true);
  assert.equal(calls.stopped, 2);
  assert.deepEqual(errors, []);
});
