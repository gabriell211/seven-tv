'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { createRequests } = require('../apps/web/tv-library.js');
const tick = () => new Promise((resolve) => setImmediate(resolve));
test('a delayed JSON result cannot repaint a newer view or schedule a refresh', async () => {
  const paints = [],
    errors = [],
    requests = [];
  const queue = createRequests(async (url, { signal }) => {
    const body = Promise.withResolvers();
    requests.push({ url, signal, body });
    return { ok: true, json: () => body.promise };
  });
  const first = queue.run(
    'home',
    (value, repeat) => {
      paints.push(value);
      repeat(() => paints.push('stale'), 0);
    },
    (e) => errors.push(e),
  );
  await tick();
  const next = queue.run(
    'series',
    (v) => paints.push(v),
    (e) => errors.push(e),
  );
  await tick();
  assert.equal(requests[0].signal.aborted, true);
  requests[1].body.resolve('series');
  await next;
  requests[0].body.resolve('home');
  await first;
  assert.deepEqual(paints, ['series']);
  assert.deepEqual(errors, []);
});
test('a session error from an abandoned request never signs out the current view', async () => {
  const errors = [],
    pending = Promise.withResolvers();
  const queue = createRequests(() => pending.promise);
  const done = queue.run('movies', assert.fail, (e) => errors.push(e));
  await tick();
  queue.cancel();
  pending.resolve({ ok: false, status: 401 });
  await done;
  assert.deepEqual(errors, []);
  const current = createRequests(async () => ({ ok: false, status: 401 }));
  await current.run('live', assert.fail, (e) => errors.push(e.message));
  assert.deepEqual(errors, ['session']);
});
test('timeout aborts the read, reports once and allows a retry', async () => {
  const results = [];
  const queue = createRequests(
    (url, { signal }) =>
      url === 'retry'
        ? Promise.resolve({ ok: true, json: async () => 42 })
        : new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('cancelled')))),
    15,
  );
  await queue.run('slow', assert.fail, (e) => results.push(e.message));
  await queue.run('retry', (v) => results.push(v), assert.fail);
  assert.deepEqual(results, ['timeout', 42]);
});
test('switching away from a loading catalog cancels scheduled polling', async () => {
  const queue = createRequests(async () => ({ ok: true, json: async () => ({ state: 'loading' }) }));
  let polled = false;
  await queue.run(
    'home',
    (_, repeat) =>
      repeat(() => {
        polled = true;
      }, 1),
    assert.fail,
  );
  queue.cancel();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(polled, false);
});

test('retry is bounded and cancelled when navigation or a 401 ends the current request', async () => {
  let calls = 0;
  const errors = [];
  const queue = createRequests(async () => ({ok:false,status:++calls === 1 ? 503 : 401}));
  await queue.run('home', assert.fail, e=>errors.push(e.message), 3);
  queue.cancel();
  await queue.run('another', assert.fail, e=>errors.push(e.message), 3);
  await new Promise(resolve=>setTimeout(resolve,1050));
  assert.equal(calls,2);
  assert.deepEqual(errors,['session']);
});
test('the current TV view recovers one timed-out poll automatically', async () => {
  let calls = 0;
  const result = Promise.withResolvers();
  const queue = createRequests((url, {signal}) => ++calls === 1
    ? new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('cancelled'))))
    : Promise.resolve({ok:true,json:async()=>42}), 30);
  await queue.run('home',result.resolve,result.reject,1);
  assert.equal(await result.promise,42);
  assert.equal(calls,2);
});
