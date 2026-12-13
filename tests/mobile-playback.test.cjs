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
