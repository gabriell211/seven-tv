'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../apps/web/tv.js'), 'utf8');
const start = source.indexOf('var errorArt = {');
const end = source.indexOf('function liveFailure(', start);

test('playback artwork maps channel, movie, episode and transport errors without covering access errors', () => {
  assert.ok(start >= 0 && end > start);
  const art = { hidden: true, removeAttribute(name) { if (name === 'src') delete this.src; } };
  const status = { hidden: false };
  const context = vm.createContext({
    nodes: { 'playback-error-art': art, 'player-status': status },
    playingItem: { kind: 'series' },
    navigator: { onLine: true },
  });
  vm.runInContext(source.slice(start, end), context);
  for (const [kind, filename] of [
    ['live', 'channel'], ['movies', 'movie'], ['series', 'episode'], ['network', 'network'],
  ]) {
    context.showPlaybackArt(kind);
    assert.equal(art.src, '/error-' + filename + '.jpg');
    assert.equal(art.hidden, false);
    assert.equal(status.hidden, true);
  }
  context.showPlaybackArt(null);
  assert.equal(art.hidden, true);
  assert.equal(status.hidden, false);
  assert.equal(context.artForPlaybackError({ message: 'provider_denied' }), null);
  assert.equal(context.artForPlaybackError({ message: 'session' }), null);
  assert.equal(context.artForPlaybackError({ name: 'TypeError' }), 'network');
  assert.equal(context.artForPlaybackError({ message: 'play_stream' }), 'series');
});
