'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createHash } = require('node:crypto');
const { createRokuLinkHandler } = require('../backend/provider/roku-link.cjs');

const origin = 'https://tv.example.test';
const owner = 'a'.repeat(64), other = 'b'.repeat(64);
const cookie = token => '__Host-seven_tv_provider=' + token;
const digest = token => createHash('sha256').update(token).digest('hex');

async function fixture(t, onInsert = async () => {}) {
  let now = Date.now(), sequence = 123456789;
  const sessions = new Set([digest(owner), digest(other)]);
  const lookups = [], inserts = [];
  const pool = {
    async query(sql, params) {
      const sessionId = params.find(value => sessions.has(value));
      if (/\bINSERT\s+INTO\b/i.test(sql)) {
        inserts.push(params);
        await onInsert(inserts.length);
        return { rows: sessionId && sessions.has(sessionId) ? [{ remaining: 2400 }] : [] };
      }
      lookups.push(params);
      return { rows: sessionId ? [{ sessionId }] : [] };
    },
  };
  const handler = createRokuLinkHandler({
    origin, pool, clock: () => now, randomCode: () => String(sequence++).padStart(10, '0'),
  });
  const server = http.createServer((req, res) => handler(req, res, new URL(req.url, origin).pathname));
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/provider/roku/';
  async function post(route, body, extra = {}) {
    const response = await fetch(base + route, {
      method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
      headers: { origin, 'content-type': 'application/json', 'x-seven-tv-login': '1', ...extra },
    });
    const text = await response.text();
    assert.equal(response.headers.has('access-control-allow-origin'), false);
    assert.match(response.headers.get('cache-control'), /\bno-store\b/);
    if (!response.ok) {
      assert.equal(response.headers.has('set-cookie'), false);
      assert.doesNotMatch(text, /[a-f0-9]{64}/);
    }
    return { status: response.status, headers: response.headers, text };
  }
  async function issue(token = owner) {
    const { status, text } = await post('code', {}, { cookie: cookie(token) });
    assert.equal(status, 200);
    const data = JSON.parse(text);
    assert.deepEqual(data, { code: data.code, expiresIn: 180 });
    assert.match(data.code, /^\d{10}$/);
    return data.code;
  }
  return {
    issue, post, lookups, inserts, sessions,
    claim: (code, headers) => post('claim', { code }, headers),
    advance: milliseconds => { now += milliseconds; },
  };
}

test('Roku codes require an active provider session', async t => {
  const app = await fixture(t);
  for (const headers of [{}, { cookie: cookie('bad') }, { cookie: cookie('c'.repeat(64)) }]) {
    assert.equal((await app.post('code', {}, headers)).status, 401);
  }
  assert.equal(app.inserts.length, 0);
});

test('Roku rejects both cross-origin requests without spending a valid code', async t => {
  const app = await fixture(t);
  const forged = { origin: 'https://other.example.test' };
  assert.equal((await app.post('code', {}, { ...forged, cookie: cookie(owner) })).status, 403);
  assert.equal(app.lookups.length, 0);
  const code = await app.issue();
  assert.equal((await app.claim(code, forged)).status, 403);
  assert.equal(app.inserts.length, 0);
  assert.equal((await app.claim(code)).status, 200);
});

test('Roku requires JSON and the explicit login header for both operations', async t => {
  const app = await fixture(t);
  for (const operation of ['code', 'claim']) {
    const headers = operation === 'code' ? { cookie: cookie(owner) } : {};
    const body = operation === 'code' ? {} : { code: '0123456789' };
    assert.equal((await app.post(operation, body, { ...headers, 'x-seven-tv-login': '0' })).status, 403);
    assert.equal((await app.post(operation, body, { ...headers, 'content-type': 'text/plain' })).status, 415);
  }
  assert.equal((await app.post('code', {}, { cookie: cookie(owner), origin: 'null' })).status, 403);
  assert.equal(app.lookups.length, 0);
  assert.equal(app.inserts.length, 0);
});

test('Roku keeps leading zeros and exchanges the code for a separate, time-limited session', async t => {
  const app = await fixture(t);
  const code = await app.issue();
  assert.equal(code, '0123456789');
  const { status, text, headers } = await app.claim(code);
  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(text), { ok: true });
  const header = headers.get('set-cookie');
  assert.match(header, /^__Host-seven_tv_provider=[a-f0-9]{64};/);
  const token = header.split(';')[0].split('=')[1];
  assert.notEqual(token, owner);
  const flags = header.split(';').slice(1).map(value => value.trim().toLowerCase());
  for (const flag of ['path=/', 'secure', 'httponly', 'samesite=strict', 'max-age=2400']) {
    assert.ok(flags.includes(flag), 'Cookie must include ' + flag);
  }
  assert.doesNotMatch(header, /;\s*domain=/i);
  assert.equal(app.inserts.length, 1);
  assert.ok(app.inserts[0].includes(digest(owner)));
  assert.ok(app.inserts[0].includes(digest(token)));
  assert.ok(!app.inserts[0].includes(token));
});

test('Roku reserves the code before the session insert and rejects concurrent and later replays', async t => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const app = await fixture(t, async count => {
    if (count === 1) {
      entered.resolve();
      await release.promise;
    }
  });
  const code = await app.issue();
  const first = app.claim(code);
  try {
    await Promise.race([entered.promise, first.then(() => assert.fail('Expected a pending session insert'))]);
    assert.equal((await app.claim(code)).status, 401);
  } finally {
    release.resolve();
  }
  assert.equal((await first).status, 200);
  assert.equal((await app.claim(code)).status, 401);
  assert.equal(app.inserts.length, 1);
});

test('Roku replaces only the previous code for the same source session', async t => {
  const app = await fixture(t);
  const replaced = await app.issue(), independent = await app.issue(other), latest = await app.issue();
  assert.equal((await app.claim(replaced)).status, 401);
  assert.equal((await app.claim(independent)).status, 200);
  assert.equal((await app.claim(latest)).status, 200);
  assert.ok(app.inserts[0].includes(digest(other)));
  assert.ok(app.inserts[1].includes(digest(owner)));
});

test('Roku refuses codes at the three-minute deadline and after source session revocation', async t => {
  const app = await fixture(t);
  const expired = await app.issue();
  const valid = await app.issue(other);
  app.advance(179_999);
  assert.equal((await app.claim(valid)).status, 200);
  app.advance(1);
  assert.equal((await app.claim(expired)).status, 401);
  assert.equal(app.inserts.length, 1);
  const revoked = await app.issue();
  app.sessions.delete(digest(owner));
  assert.equal((await app.claim(revoked)).status, 401);
  assert.equal(app.inserts.length, 2);
});

test('Roku fails closed when the session insert fails and does not expose database details', async t => {
  const app = await fixture(t, async () => { throw Error('private-database-detail'); });
  const code = await app.issue();
  const failure = await app.claim(code);
  assert.equal(failure.status, 503);
  assert.doesNotMatch(failure.text, /private-database-detail/);
  assert.equal((await app.claim(code)).status, 401);
  assert.equal(app.inserts.length, 1);
});

test('Roku requires exactly ten digits encoded as a string', async t => {
  const app = await fixture(t);
  for (const code of [undefined, 1234567890, '123456789', '01234567890', '012345678x']) {
    assert.equal((await app.claim(code)).status, 422);
  }
  assert.equal(app.inserts.length, 0);
});

test('Roku blocks the sixth claim from one IP for one minute without consuming the code', async t => {
  const app = await fixture(t);
  const code = await app.issue();
  for (let index = 0; index < 5; index++) {
    assert.equal((await app.claim('999999999' + index)).status, 401);
  }
  const limited = await app.claim(code);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
  assert.equal(app.inserts.length, 0);
  app.advance(60_000);
  assert.equal((await app.claim(code)).status, 200);
});
