'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { createDeviceSessions } = require('../../backend/provider/device-session.cjs');
const { createProviderHandler } = require('../../backend/provider/handler.cjs');
const { cookie, tokenFrom } = require('../../backend/provider/store.cjs');
const { createVault } = require('../../backend/provider/vault.cjs');

const web = path.resolve(__dirname, '../../apps/web');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};
const account = { id: 'owner', state: 'ready', total: 0, remaining: 3600 };

async function localServer(directory) {
  const key = path.join(directory, 'key.pem'),
    cert = path.join(directory, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-days',
      '1',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' }
  );
  let token, handle;
  const state = { logins: 0, challenges: 0, resumes: 0, revocations: 0, failMe: false, failLogout: false };
  const service = {
    async login(username, password, source) {
      state.source = source;
      if (username !== 'tv-user' || password !== 'tv-password') throw new Error('Unexpected login');
      state.logins++;
      token = randomBytes(32).toString('hex');
      return { cookie: cookie(token) };
    },
  };
  const store = {
    async find(header) {
      return token && tokenFrom(header) === token ? account : null;
    },
    async revoke(header) {
      if (!token || tokenFrom(header) !== token) throw new Error('Unexpected logout');
      state.revocations++;
      token = null;
      return cookie('', 0);
    },
    async home() {
      return {
        state: 'ready',
        counts: { live: 0, movies: 0, series: 0 },
        movies: [],
        series: [],
        channels: [],
      };
    },
  };
  const server = https.createServer(
    { key: await fs.readFile(key), cert: await fs.readFile(cert) },
    async (req, res) => {
      const route = req.url.split('?')[0];
      res.setHeader('Cache-Control', 'no-store');
      if (route === '/api/auth/readiness') {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ loginEnabled: true, providerLoginEnabled: true, providerSources: [{id: 'infinity', label: 'Infinity'}, {id: 'second', label: 'Alternativo'}] }));
      }
      if (route.startsWith('/api/provider/')) {
        if (route === '/api/provider/me' && state.failMe) {
          state.failMe = false;
          res.writeHead(503);
          return res.end();
        }
        if (route === '/api/provider/logout' && state.failLogout) {
          state.failLogout = false;
          res.writeHead(503);
          return res.end();
        }
        if (route === '/api/provider/challenge') state.challenges++;
        if (route === '/api/provider/resume') state.resumes++;
        return handle(req, res);
      }
      if (/^\/[a-z0-9-]+\.(html|js|css|svg)$/.test(route)) {
        try {
          const data = await fs.readFile(path.join(web, path.basename(route)));
          res.setHeader('Content-Type', types[path.extname(route)]);
          return res.end(data);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
      // This test exercises authentication only. The browser CI job does not install media dependencies.
      res.writeHead(route === '/hls.min.js' ? 204 : 404);
      res.end();
    }
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'https://127.0.0.1:' + server.address().port;
  handle = createProviderHandler({
    origin,
    store,
    service,
    devices: createDeviceSessions(createVault(randomBytes(32)), store),
    hls: { async logout() {} },
  });
  return { server, origin, state };
}

test('TV keeps one login through restarts, retries an outage and restores missing cookies until logout', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'seven-tv-profile-'));
  let server, context;
  t.after(async () => {
    if (context) await context.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  });
  const local = await localServer(directory);
  server = local.server;
  const { origin, state } = local;
  const errors = [];
  async function reopen() {
    if (context) await context.close();
    context = await chromium.launchPersistentContext(path.join(directory, 'profile'), {
      executablePath: process.env.TV_CHROMIUM || undefined,
      args: ['--disable-gpu'],
      userAgent: 'webOS Smart-TV',
      ignoreHTTPSErrors: true,
      viewport: { width: 1280, height: 720 },
    });
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
    );
    const page = context.pages()[0] || (await context.newPage());
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(origin + '/acesso.html', { waitUntil: 'commit' });
    return page;
  }
  async function onTV(page) {
    await page.waitForURL(origin + '/tv.html');
    await page.locator('.home-hero').waitFor();
    assert.equal(state.logins, 1);
  }
  const sessionCookie = async () =>
    (await context.cookies(origin)).find((c) => c.name === '__Host-seven_tv_provider');

  let page = await reopen();
  await page.locator('#username').waitFor();
  await page.fill('#password', 'clear-before-switch');
  await page.focus('#username');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('#password'), '');
  assert.equal(await page.locator('#provider-sources [aria-pressed=true]').textContent(), 'Alternativo');
  await page.fill('#username', 'tv-user');
  await page.fill('#password', 'tv-password');
  await page.click('#login-submit');
  await onTV(page);
  assert.equal(state.source, 'second');
  const saved = await sessionCookie();
  assert.ok(saved?.secure && saved.httpOnly && saved.expires > Date.now() / 1000);

  state.failMe = true;
  page = await reopen();
  await page.locator('#retry').waitFor();
  assert.equal(await page.isVisible('#login'), false);
  await onTV(page);
  assert.equal(state.challenges, 0);
  assert.equal(state.resumes, 0);
  assert.ok((await sessionCookie())?.value === saved.value);

  await context.clearCookies();
  assert.equal(await sessionCookie(), undefined);
  page = await reopen();
  await onTV(page);
  assert.equal(state.challenges, 1);
  assert.equal(state.resumes, 1);
  assert.ok((await sessionCookie())?.value === saved.value);

  state.failLogout = true;
  await page.click('#logout');
  await page.locator('#status').filter({ hasText: 'Não foi possível sair' }).waitFor();
  assert.equal(page.url(), origin + '/tv.html');
  assert.ok(await page.isEnabled('#logout'));
  assert.equal(state.revocations, 0);
  assert.ok(await sessionCookie());

  await page.click('#logout');
  await page.waitForURL(origin + '/acesso.html');
  await page.locator('#login').waitFor();
  assert.equal(state.revocations, 1);
  assert.equal(await sessionCookie(), undefined);
  page = await reopen();
  await page.locator('#login').waitFor();
  assert.equal(state.challenges, 1);
  assert.equal(state.resumes, 1);
  assert.equal(state.logins, 1);
  assert.deepEqual(errors, []);
});
