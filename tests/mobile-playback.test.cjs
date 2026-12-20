'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../platforms/android/mobile/src/main/assets/playback.js'), 'utf8');

test('reopening a channel waits for the previous play and its HLS cleanup', async () => {
  const element = { querySelector: () => element, focus() {}, classList: { add() {}, remove() {} } };
  const document = { body: element, querySelector: () => element };
  const createPlayback = vm.runInNewContext(source + '\ncreatePlayback', { document, crypto });
  const item = { id: 'aaaaaaaa-aaaa-4aaa-aaaa-000000000010', kind: 'live', title: 'Canal' };
  const play = '/api/provider/items/' + item.id + '/play';
  const stream = '/api/provider/streams/aaaaaaaa-aaaa-4aaa-aaaa-000000000011';
  const media = { type: 'hls', url: stream + '/index.m3u8', stop: stream + '/stop' };
  const calls = [];
  const commands = [];
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  const stopping = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  const player = createPlayback({
    send: (command) => commands.push(command),
    onOpen() {},
    refresh() {},
    async api(path) {
      calls.push(path);
      if (path === media.stop) {
        stopping.resolve();
        return stopped.promise;
      }
      started.resolve();
      return response.promise;
    },
  });
  const first = player.play(item);
  await started.promise;
  player.close();
  const second = player.play(item);
  response.resolve(media);
  await stopping.promise;
  await first;
  assert.deepEqual(calls, [play, media.stop]);
  assert.equal(commands.length, 0);
  stopped.resolve();
  await second;
  assert.deepEqual(calls, [play, media.stop, play]);
  assert.equal(commands.length, 1);
  assert.equal(commands[0].token, 2);
  player.event(1, 'error');
  assert.equal(player.close(), true);
  assert.deepEqual(calls, [play, media.stop, play, media.stop]);
});

test('terminal failures select the matching artwork while access errors keep their message', async () => {
  async function failure(kind, error) {
    const art = { hidden: true }, heading = {}, detail = {}, retry = {};
    const overlay = {
      hidden: true,
      querySelector(selector) {
        return selector === '.video-loader' ? { hidden: true } : { focus() {}, hidden: false };
      },
    };
    const panel = {
      hidden: true,
      querySelector(selector) {
        return selector === '#failure-art' ? art :
          selector === 'h2' ? heading : selector === 'p' ? detail : retry;
      },
    };
    const app = { inert: false };
    const document = {
      body: { classList: { add() {}, remove() {} } },
      querySelector(selector) {
        return selector === '#opening' ? overlay :
          selector === '#failure' ? panel : app;
      },
    };
    const createPlayback = vm.runInNewContext(source + '\ncreatePlayback', {
      document, crypto, navigator: { onLine: true },
    });
    const player = createPlayback({ send() {}, onOpen() {}, refresh() {}, notify() {},
      async api() { throw error; } });
    await player.play({ id: 'aaaaaaaa-aaaa-4aaa-aaaa-000000000010', kind, title: 'Teste' });
    return { art, heading, detail };
  }
  for (const [kind, file] of [
    ['live', 'channel'], ['movies', 'movie'], ['series', 'episode'],
  ]) {
    const result = await failure(kind, { status: 503 });
    assert.equal(result.art.src, 'error-' + file + '.jpg');
    assert.equal(result.art.hidden, false);
  }
  const offline = await failure('movies', { name: 'AbortError' });
  assert.equal(offline.art.src, 'error-network.jpg');
  const denied = await failure('movies', { code: 'provider_denied', status: 403 });
  assert.equal(denied.art.hidden, true);
  assert.match(denied.detail.textContent, /fonte selecionada/);
});

