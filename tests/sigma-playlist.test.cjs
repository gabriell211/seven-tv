'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { randomBytes } = require('node:crypto');
const { setImmediate: tick } = require('node:timers/promises');
const { createVault } = require('../backend/provider/vault.cjs');
const { createProviderNetwork } = require('../backend/provider/network.cjs');
const { createProviderService } = require('../backend/provider/service.cjs');
const { createSigmaClient, BASE } = require('../backend/sigma/client.cjs');
const { createSigmaPlaylist, configuredSigmaPlaylist } = require('../backend/sigma/playlist.cjs');
const credentials = { username: 'account+tv', password: 'private-pass' };
const primary =
  'https://source.test/get.php?username=account%2Btv&password=private-pass&type=m3u_plus&output=mpegts';
const extra = 'https://source.test/export/opaque';
const active = {
  id: 'test-only',
  username: credentials.username,
  status: 'ACTIVE',
  m3u_url: extra,
  expires_at: '2030-01-01T00:00:00Z',
};
const movie = 'https://source.test/movie/account+tv/private-pass/4.mp4';
const episode = 'https://source.test/series/account+tv/private-pass/4.mp4';
const channel = 'https://source.test/live/account+tv/private-pass/2.ts';
const playlist = (rows) =>
  '#EXTM3U\n' +
  rows.map(([title, url]) => '#EXTINF:-1 group-title="G",' + title + '\n' + url + '\n').join('');
const collect = async (iter) => {
  const out = [];
  for await (const item of iter) out.push(item);
  return out;
};
function setup({
  data = active,
  status = 200,
  headers = {},
  body = null,
  source = playlist([
    ['TV', channel],
    ['Movie', movie],
  ]),
  supplement = playlist([
    ['TV', channel],
    ['Movie', movie],
    ['Show S02 E07', episode],
  ]),
} = {}) {
  let now = Date.parse('2026-12-12T12:00:00Z');
  const requests = [],
    feeds = [],
    logs = [],
    imports = [],
    sessions = [];
  const clock = () => now;
  const client = createSigmaClient({
    token: 'fixture-only',
    clock,
    delay: async (n) => {
      now += n;
    },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response(body ?? JSON.stringify({ data }), { status, headers });
    },
  });
  const policy = createProviderNetwork({ sourceOrigin: 'https://source.test' });
  const network = {
    ...policy,
    open: async (url, options) => {
      feeds.push({ url, options });
      const stream = Readable.from([Buffer.from(url === primary ? source : supplement)]);
      stream.statusCode = 200;
      return stream;
    },
  };
  const gate = { exclusive: (fn) => fn() };
  const logger = (line) => logs.push(line);
  const sigma = createSigmaPlaylist({
    network,
    client,
    gate,
    clock,
    logger,
    pause: async (n) => {
      now += n;
    },
  });
  const vault = createVault(randomBytes(32));
  const account = { id: vault.id(network.sourceOrigin + ':' + credentials.username) };
  const store = {
    credentials: async () => credentials,
    issue: async (id) => {
      sessions.push(id);
      return 'cookie';
    },
    import: async (id, entries, { extraSources }) => {
      const all = await collect(entries);
      if (extraSources)
        for await (const items of extraSources) {
          all.push(...(await collect(items)));
          break;
        }
      imports.push(all);
      return { state: 'ready' };
    },
  };
  const service = createProviderService({ network, store, vault, sigma, clock, logger });
  return {
    service,
    account,
    requests,
    feeds,
    sessions,
    imports,
    logs,
    sigma,
    advance: (n) => {
      now += n;
    },
  };
}
test('verified login adds Sigma episodes without duplicating channels or movies and sends Bearer only to Sigma', async () => {
  const f = setup();
  assert.deepEqual(await f.service.login(credentials.username, credentials.password), { cookie: 'cookie' });
  await tick();
  await f.service.close();
  assert.deepEqual(f.sessions, [f.account.id]);
  assert.equal(f.requests.length, 1);
  const { url, options } = f.requests[0];
  assert.equal(url, BASE + '/customers/by-username/account%2Btv');
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.Authorization, 'Bearer fixture-only');
  assert.deepEqual(
    f.feeds.map((x) => x.url),
    [primary, extra],
  );
  assert.ok(f.feeds.every(({ options }) => options.kind === 'playlist' && !options.headers));
  assert.deepEqual(
    f.imports[0].map((x) => x.kind),
    ['live', 'movies', 'series'],
  );
  assert.equal(f.imports[0][2].season, 2);
  assert.equal(f.imports[0][2].episode, 7);
  assert.deepEqual(f.logs, []);
});
test('a valid reseller token cannot authenticate a failed subscriber login', async () => {
  const f = setup();
  await assert.rejects(f.service.login(credentials.username, 'wrong'), { code: 'credentials' });
  assert.equal(f.requests.length, 0);
  assert.equal(f.sessions.length, 0);
  assert.deepEqual(f.imports, []);
  await f.service.close();
});
test('saved sessions trigger a single background refresh without issuing another cookie', async () => {
  const f = setup();
  f.service.refresh(f.account);
  f.service.refresh(f.account);
  await tick();
  f.service.refresh(f.account);
  await tick();
  assert.equal(f.imports.length, 1);
  assert.equal(f.requests.length, 1);
  f.advance(6 * 3600 * 1000);
  f.service.refresh(f.account);
  await tick();
  assert.equal(f.imports.length, 2);
  assert.deepEqual(f.sessions, []);
  await f.service.close();
});
test('null fields, inactive, deleted, expired and mismatched customers do not supply media', async () => {
  for (const change of [
    { username: 'other' },
    { password: 'wrong' },
    { status: 'INACTIVE' },
    { status: 'EXPIRED' },
    { deleted_at: '2025-01-01T12:00:00Z' },
    { id: '' },
    { expires_at: 'invalid' },
    { expires_at: '2020-01-01T00:00:00Z' },
    { m3u_url: null, playlist: null, m3u_url_short: null },
  ]) {
    const f = setup({ data: { ...active, ...change } });
    assert.deepEqual(await f.sigma.resolve(credentials, primary), []);
    assert.equal(f.feeds.length, 0);
  }
});
test('secondary playlist must be permitted, unambiguous and different from the original', async () => {
  for (const target of [
    'http://source.test/',
    'file:///secret',
    'https://source.test:8888/x',
    'https://disallowed.test/x',
    'https://127.0.0.1/',
    'https://user:pass@source.test/m3u',
    'https://source.test/x?username=other',
    'https://source.test/x?password=other',
    'https://source.test/x?username=account%2Btv&username=account%2Btv',
    'https://source.test/get.php?password=private-pass&username=account%2Btv&output=mpegts&type=m3u_plus',
  ]) {
    const f = setup({ data: { ...active, m3u_url: target } });
    assert.deepEqual(await f.sigma.resolve(credentials, primary), []);
  }
  const f = setup({ data: { ...active, m3u_url: null, playlist: extra, m3u_url_short: extra } });
  assert.deepEqual(await f.sigma.resolve(credentials, primary), [extra]);
  const g = setup({ data: { ...active, m3u_url: null, m3u_url_short: extra } });
  assert.deepEqual(await g.sigma.resolve(credentials, primary), [extra]);
});
test('a later item with different credentials, an unsafe URL or invalid syntax rejects the entire extra feed', async () => {
  for (const bad of [
    episode.replace('private-pass', 'wrong'),
    episode + '?username=other',
    episode.replace('source.test', '127.0.0.1'),
    episode.replace('/series/', '/series/other/pass/'),
    'not-a-url',
  ]) {
    const f = setup({
      supplement: playlist([
        ['Movie', movie],
        ['Show S02 E07', bad],
      ]),
    });
    await assert.rejects(collect(f.sigma.videos(extra, credentials)));
  }
});
test('denials, rate limits, duplicate usernames and HTML never block the main playlist or leak customer data', async () => {
  for (const status of [401, 402, 403, 404, 409, 429, 500, 200]) {
    const f = setup({ status, body: '<html>private-pass</html>', headers: { 'retry-after': '20' } });
    await f.service.login(credentials.username, credentials.password);
    await tick();
    assert.equal(f.imports[0].length, 2);
    assert.equal(f.feeds.length, 1);
    assert.doesNotMatch(f.logs.join(' '), /account|private-pass|fixture-only|html|https:/);
    if (status === 429) {
      await f.sigma.resolve(credentials, primary);
      assert.equal(f.requests.length, 1);
      f.advance(21000);
      await f.sigma.resolve(credentials, primary);
      assert.equal(f.requests.length, 2);
    }
    await f.service.close();
  }
});
test('integration is opt-in and missing credentials leave the normal login available', () => {
  const logs = [];
  for (const env of [{ SIGMA_API_TOKEN: 'fixture-only' }, { SEVEN_TV_SIGMA_PLAYLIST_ENABLED: 'true' }]) {
    assert.equal(configuredSigmaPlaylist({ env, logger: (l) => logs.push(l) }), null);
  }
  assert.deepEqual(logs, ['seven_tv_sigma_playlist_not_configured']);
});
test('short playlist redirects cannot change the subscriber, downgrade HTTPS or leave the approved hosts', async () => {
  for (const location of [
    'https://source.test/get.php?username=other',
    'http://source.test/export',
    'https://unapproved.test/new',
    'https://source.test/?password=wrong',
  ]) {
    let calls = 0;
    const { EventEmitter } = require('node:events');
    const network = createProviderNetwork({
      allowHttp: true,
      sourceOrigin: 'https://source.test',
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      requestImpl: (url, options, respond) => {
        calls++;
        assert.equal(options.headers.Authorization, undefined);
        const req = new EventEmitter();
        req.setTimeout = () => {};
        req.end = () => respond({ statusCode: 302, headers: { location }, destroy() {} });
        return req;
      },
    });
    const sigma = createSigmaPlaylist({ network });
    await assert.rejects(collect(sigma.videos(extra, credentials)), { code: 'destination' });
    assert.equal(calls, 1);
  }
});
test('a restored session rebuilds only the base after revocation and defers transient failures', async () => {
  const data = { ...active };
  const f = setup({ data });
  assert.ok(f.service.refresh(f.account));
  await tick();
  assert.equal(f.imports[0].length, 3);
  data.status = 'EXPIRED';
  f.advance(6 * 3600000);
  assert.ok(f.service.refresh(f.account));
  await tick();
  assert.deepEqual(
    f.imports[1].map((x) => x.kind),
    ['live', 'movies'],
  );
  await f.service.close();
  const offline = setup({ status: 403 });
  offline.service.refresh(offline.account);
  await tick();
  assert.equal(offline.service.refresh(offline.account), false);
  offline.advance(61000);
  assert.ok(offline.service.refresh(offline.account));
  await tick();
  assert.equal(offline.requests.length, 2);
  assert.equal(offline.imports.length, 0);
  await offline.service.close();
});
test('only an explicit matching server ID is accepted in a multi-server deployment', async () => {
  const network = createProviderNetwork({ sourceOrigin: 'https://source.test' });
  const client = {
    customerByUsername: async () => ({ httpStatus: 200, data: { ...active, server_id: 'A' } }),
  };
  const gate = { exclusive: (fn) => fn() };
  for (const serverId of ['A', 'B']) {
    const sigma = createSigmaPlaylist({
      network,
      client,
      gate,
      serverId,
      pause: async () => {},
      clock: () => 0,
    });
    assert.deepEqual(await sigma.resolve(credentials, primary), serverId === 'A' ? [extra] : []);
  }
  const busy = createSigmaPlaylist({ network, client, gate: { exclusive: async () => ({ state: 'busy' }) } });
  assert.equal(await busy.resolve(credentials, primary), null);
});
test('a password change during import replaces the old import before publishing the new feed', async () => {
  const versions = [],
    done = [];
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const vault = createVault(randomBytes(32));
  const store = {
    issue: async () => 'cookie',
    import: async (id, entries, { credentialVersion }) => {
      versions.push(credentialVersion);
      if (versions.length === 1) await held;
      for await (const item of entries) done.push(item.title);
    },
  };
  const network = {
    sourceOrigin: 'https://source.test',
    validate() {},
    open: async (url) => {
      const value = new URL(url).searchParams.get('password');
      return Readable.from([
        Buffer.from(playlist([[value, 'https://source.test/movie/demo/' + value + '/1.mp4']])),
      ]);
    },
  };
  const service = createProviderService({ network, store, vault });
  await service.login('demo', 'first');
  await service.login('demo', 'second');
  assert.equal(versions.length, 1);
  release();
  await tick();
  assert.equal(versions.length, 2);
  assert.notEqual(versions[0], versions[1]);
  assert.equal(done.at(-1), 'second');
  await service.close();
});

test('a secondary playlist never triggers a reseller lookup on login or session restore', async () => {
  let issued, requests = 0, total = 0;
  const selected = {
    ...createProviderNetwork({ sourceOrigin: 'https://secondary.test' }),
    open: async () => Readable.from([Buffer.from(playlist([['Movie',movie.replace('source.test','secondary.test')]]))]),
  };
  const network = { sourceOrigin:'https://primary.test', select: (id) => {
    assert.equal(id,'extra');
    return selected;
  }};
  const vault = createVault(randomBytes(32));
  const store = {
    async issue(id, data) { issued = {id, data}; return 'cookie'; },
    async credentials(){ return issued.data; },
    async import(id, entries, { extraSources }) {
      assert.equal(extraSources,null);
      total += (await collect(entries)).length;
    },
  };
  const options = { network, vault, store, sigma:{async resolve(){requests++;return []}} };
  const service = createProviderService(options);
  await service.login(credentials.username, credentials.password, 'extra');
  await tick();
  await service.close();
  assert.equal(total,1);
  assert.equal(issued.id,vault.id('https://secondary.test:'+credentials.username));
  const restored = createProviderService(options);
  restored.refresh({id:issued.id});
  await tick();
  await restored.close();
  assert.equal(requests,0);
});
