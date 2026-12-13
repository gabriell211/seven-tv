'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../apps/web/tv.js'), 'utf8');
const start = source.slice(source.indexOf('function startLiveVideo('), source.indexOf('function fullscreenElement('));

function player() {
  const video = Object.assign(new EventTarget(), { paused: false, currentTime: 0, videoWidth: 0 });
  let timer, rejected;
  const calls = { fallback: 0, errors: 0, ended: 0, play: 0 };
  const ctx = vm.createContext({
    nodes: { video, 'player-status': {} },
    playSequence: 3,
    disposeLivePlayback: null,
    liveActive: () => true,
    showVideoLoader() {},
    liveFailure() { calls.errors++; ctx.disposeLivePlayback(); },
    playVideo(_, fail) { rejected = fail; calls.play++; },
    setTimeout(fn, ms) { timer = { fn, ms }; return timer; },
    clearTimeout(id) { if (timer === id) timer = null; },
  });
  vm.runInContext(start, ctx);
  ctx.startLiveVideo(3, () => calls.fallback++, () => calls.ended++);
  return { ctx, video, calls, timer: () => timer, rejected: () => rejected };
}

test('webOS switches once on silent native stalls and ignores the old play promise', () => {
  const p = player();
  const stale = p.rejected();
  assert.equal(p.timer().ms, 12000);
  p.timer().fn();
  stale({ name: 'NotSupportedError' });
  assert.deepEqual(p.calls, { fallback: 1, errors: 0, ended: 0, play: 2 });
  p.timer().fn();
  assert.equal(p.calls.errors, 1);
  assert.equal(p.calls.fallback, 1);
  assert.equal(p.timer()?.ms === 12000, false);
});

test('playing video, pause, blocked autoplay, switching channels and closing never restart playback', () => {
  const p = player();
  p.video.videoWidth = 1280;
  p.video.currentTime = 3;
  p.timer().fn();
  p.video.paused = true;
  p.video.dispatchEvent(new Event('pause'));
  assert.equal(p.timer(), null);
  p.video.paused = false;
  p.video.dispatchEvent(new Event('play'));
  const old = p.timer();
  p.ctx.playSequence++;
  old.fn();
  p.ctx.disposeLivePlayback();
  p.video.error = { code: 4 };
  p.video.dispatchEvent(new Event('error'));
  assert.equal(p.calls.fallback, 0);
  assert.equal(p.calls.errors, 0);
  const blocked = player();
  blocked.rejected()({ name: 'NotAllowedError' });
  assert.equal(blocked.timer(), null);
  assert.equal(blocked.calls.fallback, 0);
});
