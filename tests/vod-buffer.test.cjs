'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { ahead, create } = require('../apps/web/vod-buffer.js');
function fixture(t, extra = {}) {
  let time = 0,
    next = 0;
  const timers = new Map(),
    events = new Map(),
    states = [];
  const video = {
    currentTime: 0,
    duration: 100,
    readyState: 3,
    paused: true,
    ended: false,
    error: null,
    ranges: [],
    plays: 0,
    addEventListener(n, f) {
      if (!events.has(n)) events.set(n, new Set());
      events.get(n).add(f);
    },
    removeEventListener(n, f) {
      events.get(n)?.delete(f);
    },
    dispatch(n) {
      for (const f of [...(events.get(n) || [])]) f();
    },
    play() {
      this.plays++;
      this.paused = false;
      this.dispatch('play');
      this.dispatch('playing');
      return Promise.resolve();
    },
    pause() {
      if (!this.paused) {
        this.paused = true;
        this.dispatch('pause');
      }
    },
    get buffered() {
      return {
        length: this.ranges.length,
        start: (i) => this.ranges[i][0],
        end: (i) => this.ranges[i][1],
      };
    },
  };
  const scheduler = {
    setTimeout(f, delay) {
      const id = ++next;
      timers.set(id, { f, at: time + delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };
  function advance(ms) {
    const end = time + ms;
    for (;;) {
      const task = [...timers].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!task) break;
      time = task[1].at;
      timers.delete(task[0]);
      task[1].f();
    }
    time = end;
  }
  const controller = create({
    video,
    onState: (s) => states.push(s),
    now: () => time,
    ...scheduler,
    ...extra,
  });
  t.after(() => controller.dispose());
  return { video, controller, advance, states, timers, events };
}
test('buffer starts with a reserve and uses a larger refill threshold after starvation', (t) => {
  const f = fixture(t),
    v = f.video;
  f.controller.start();
  v.ranges = [[0, 3.9]];
  v.dispatch('progress');
  assert.equal(v.plays, 0);
  v.ranges = [[0, 4.2]];
  v.dispatch('canplay');
  assert.equal(v.plays, 1);
  v.currentTime = 4;
  v.ranges = [[0, 4.1]];
  v.dispatch('waiting');
  assert.equal(v.paused, true);
  v.ranges = [[0, 11.9]];
  v.dispatch('progress');
  assert.equal(v.plays, 1);
  v.ranges = [[0, 12.1]];
  v.dispatch('progress');
  assert.equal(v.plays, 2);
  assert.equal(f.states.at(-1).phase, 'playing');
});
test('buffer counts the current range, supports short endings and avoids waiting forever for native preload caps', (t) => {
  const f = fixture(t),
    v = f.video;
  v.currentTime = 3;
  v.ranges = [
    [0, 2],
    [5, 20],
  ];
  assert.equal(ahead(v), 0);
  f.controller.start();
  f.advance(9000);
  assert.equal(v.plays, 0);
  v.ranges = [[3, 4.1]];
  v.dispatch('progress');
  assert.equal(v.plays, 1);
  const short = fixture(t);
  short.video.duration = 2;
  short.video.ranges = [[0, 2]];
  short.controller.start();
  assert.equal(short.video.plays, 1);
});
test('user pause and seeking while paused never cause an automatic resume', (t) => {
  const f = fixture(t),
    v = f.video;
  v.ranges = [[0, 20]];
  f.controller.start();
  v.pause();
  const count = v.plays;
  v.currentTime = 10;
  v.dispatch('seeking');
  v.ranges = [[0, 40]];
  v.dispatch('progress');
  v.dispatch('seeked');
  f.advance(3000);
  assert.equal(v.paused, true);
  assert.equal(v.plays, count);
  assert.equal(f.states.at(-1).phase, 'paused');
});
test('network recovery preserves MP4 position and is limited to two delayed retries', (t) => {
  let f,
    reloads = 0;
  f = fixture(t, {
    restorePosition: true,
    reload(position) {
      reloads++;
      assert.equal(position, 32);
      f.video.currentTime = 0;
      f.video.readyState = 0;
      f.video.ranges = [];
      f.video.error = null;
      f.video.dispatch('pause');
    },
  });
  const v = f.video;
  v.currentTime = 32;
  v.ranges = [[32, 45]];
  f.controller.start();
  v.error = { code: 2 };
  v.dispatch('error');
  f.advance(999);
  assert.equal(reloads, 0);
  f.advance(1);
  assert.equal(reloads, 1);
  v.readyState = 3;
  v.ranges = [[32, 45]];
  v.dispatch('loadedmetadata');
  assert.equal(v.currentTime, 32);
  assert.equal(v.paused, false);
  v.error = { code: 2 };
  v.dispatch('error');
  f.advance(2000);
  assert.equal(reloads, 2);
  v.error = { code: 2 };
  v.dispatch('error');
  assert.equal(f.states.at(-1).phase, 'error');
  f.advance(10000);
  assert.equal(reloads, 2);
});
test('autoplay rejection waits for user input and decoder errors do not trigger network retries', async (t) => {
  let reloads = 0;
  const f = fixture(t, {
      reload() {
        reloads++;
      },
    }),
    v = f.video;
  v.ranges = [[0, 10]];
  v.play = function () {
    this.plays++;
    return Promise.reject(Error('gesture'));
  };
  f.controller.start();
  await Promise.resolve();
  assert.equal(f.states.at(-1).phase, 'gesture');
  const count = v.plays;
  v.dispatch('progress');
  assert.equal(v.plays, count);
  v.error = { code: 4 };
  v.dispatch('error');
  f.advance(10000);
  assert.equal(reloads, 0);
  assert.equal(f.states.at(-1).phase, 'error');
});
test('closing the player cancels recovery and releases all listeners and timers', (t) => {
  let reloads = 0;
  const f = fixture(t, {
    reload() {
      reloads++;
    },
  });
  f.controller.start();
  f.controller.recover('network');
  f.controller.dispose();
  f.advance(10000);
  assert.equal(reloads, 0);
  assert.equal(f.timers.size, 0);
  assert.equal(
    [...f.events.values()].reduce((n, s) => n + s.size, 0),
    0
  );
});
test('resume waits for metadata and restores the saved position before starting', (t) => {
  const f = fixture(t, { startPosition: 32 }),
    v = f.video;
  v.readyState = 0;
  f.controller.start();
  assert.equal(v.plays, 0);
  assert.equal(v.currentTime, 0);
  v.readyState = 3;
  v.ranges = [[32, 45]];
  v.dispatch('loadedmetadata');
  assert.equal(v.currentTime, 32);
  assert.equal(v.paused, false);
});

test('explicit pause during initial buffering prevents autoplay until user resumes', (t) => {
  const f = fixture(t),
    v = f.video;
  f.controller.start();
  assert.equal(f.controller.wantsPlayback(), true);
  f.controller.requestPause();
  v.ranges = [[0, 20]];
  v.dispatch('progress');
  f.advance(1000);
  assert.equal(v.plays, 0);
  assert.equal(f.controller.wantsPlayback(), false);
  f.controller.requestPlay();
  assert.equal(v.plays, 1);
  assert.equal(f.controller.wantsPlayback(), true);
  f.controller.requestPause();
  assert.equal(v.paused, true);
  assert.equal(f.controller.wantsPlayback(), false);
});

test('native MP4 starts without a fixed buffer reserve and does not pause on waiting or seek', (t) => {
  const f = fixture(t, { direct: true }),
    v = f.video;
  v.readyState = 2;
  v.ranges = [];
  f.controller.start();
  assert.equal(v.plays, 1);
  assert.equal(v.paused, false);
  v.dispatch('waiting');
  v.dispatch('seeking');
  assert.equal(v.paused, false);
  assert.equal(v.plays, 1);
  f.controller.requestPause();
  v.dispatch('progress');
  assert.equal(v.paused, true);
  assert.equal(v.plays, 1);
});

test('TV browsers select native HLS by capability and keep a compatibility path', () => {
  const { playbackMode } = require('../apps/web/vod-buffer.js');
  const yes = { canPlayType: (type) => (type === 'application/x-mpegURL' ? 'maybe' : '') };
  for (const ua of [
    'webOS',
    'Mozilla/5.0 (Web0S; Linux/SmartTV)',
    'SMART-TV; Tizen 7.0',
    'Android TV',
  ]) {
    assert.deepEqual(playbackMode(yes, ua, 'hls', true), {
      engine: 'native',
      startImmediately: true,
      fallback: true,
    });
    assert.equal(playbackMode(yes, ua, 'hls', false).fallback, false);
    assert.equal(playbackMode({ canPlayType: () => 'no' }, ua, 'hls', true).engine, 'mse');
    assert.equal(playbackMode({}, ua, 'hls', false).engine, 'unsupported');
    assert.deepEqual(playbackMode(yes, ua, 'mp4', true), {
      engine: 'native',
      startImmediately: true,
      fallback: false,
    });
  }
  assert.equal(playbackMode(yes, 'Desktop', 'hls', true).engine, 'mse');
  assert.equal(playbackMode(yes, 'Desktop', 'mp4', false).startImmediately, false);
});
test('native TV starts with empty preload and restores an MP4 once metadata arrives', (t) => {
  const f = fixture(t, { direct: true, startImmediately: true, startPosition: 45 }),
    v = f.video;
  v.readyState = 0;
  v.duration = NaN;
  f.controller.start();
  assert.equal(v.plays, 1);
  v.duration = 100;
  v.readyState = 1;
  v.dispatch('loadedmetadata');
  assert.equal(v.currentTime, 45);
  v.dispatch('waiting');
  v.dispatch('seeking');
  f.advance(3000);
  assert.equal(v.plays, 1);
  assert.equal(v.paused, false);
  f.controller.requestPause();
  f.advance(25000);
  assert.equal(v.plays, 1);
  assert.equal(v.paused, true);
});
test('a blocked autoplay requests one OK press without switching streams', async (t) => {
  let fallbacks = 0;
  const f = fixture(t, { direct: true, startImmediately: true, onFallback: () => fallbacks++ }),
    v = f.video;
  const play = v.play;
  v.play = () => Promise.reject({ name: 'NotAllowedError' });
  f.controller.start();
  await Promise.resolve();
  f.advance(24000);
  assert.equal(f.states.at(-1).phase, 'gesture');
  assert.equal(fallbacks, 0);
  v.play = play;
  f.controller.requestPlay();
  assert.equal(f.states.at(-1).phase, 'playing');
});
test('a native TV decoder rejection falls back once before playback and never loops', async (t) => {
  let fallbacks = 0;
  const f = fixture(t, { direct: true, startImmediately: true, onFallback: () => fallbacks++ }),
    v = f.video;
  v.play = () => Promise.reject({ name: 'NotSupportedError' });
  f.controller.start();
  await Promise.resolve();
  assert.equal(fallbacks, 1);
  v.error = { code: 4 };
  v.dispatch('error');
  f.advance(30000);
  assert.equal(fallbacks, 1);
  assert.equal(f.states.at(-1).phase, 'error');
});
test('a pending native start times out, but closing or pausing cancels fallback', (t) => {
  for (const action of ['timeout', 'close', 'pause']) {
    let fallback = 0;
    const f = fixture(t, { direct: true, startImmediately: true, onFallback: () => fallback++ }),
      v = f.video;
    v.play = () => new Promise(() => {});
    f.controller.start();
    if (action === 'close') f.controller.dispose();
    if (action === 'pause') f.controller.requestPause();
    f.advance(21000);
    assert.equal(fallback, action === 'timeout' ? 1 : 0);
    f.advance(21000);
    if (action === 'timeout') assert.equal(f.states.at(-1).phase, 'error');
  }
});
test('a delayed rejected play does not override an explicit pause', async (t) => {
  const first = Promise.withResolvers(),
    f = fixture(t, { direct: true, startImmediately: true });
  f.video.play = () => first.promise;
  f.controller.start();
  f.controller.requestPause();
  first.reject({ name: 'AbortError' });
  await Promise.resolve();
  assert.equal(f.states.at(-1).phase, 'paused');
});

test('HLS starts on the first video frame after an initial audio offset', (t) => {
  const f = fixture(t);
  f.video.ranges = [[0.083333, 6]];
  f.controller.start();
  assert.equal(f.video.currentTime, 0.083333);
  assert.equal(f.video.plays, 1);
  f.video.currentTime = 0;
  f.controller.check();
  assert.equal(f.video.currentTime, 0);
});

test('webOS resumes when the clock advances after seeking without another playing event', (t) => {
  const f = fixture(t, { direct: true, startImmediately: true, startPosition: 45 });
  const v = f.video;
  v.readyState = 0;
  f.controller.start();
  v.readyState = 3;
  v.dispatch('loadedmetadata');
  v.seeking = true;
  v.dispatch('seeking');
  v.dispatch('waiting');
  f.advance(500);
  assert.equal(v.currentTime, 45);
  assert.equal(f.states.at(-1).phase, 'buffering');
  v.seeking = false;
  v.dispatch('seeked');
  f.advance(500);
  assert.equal(f.states.at(-1).phase, 'buffering');
  for (let elapsed = 1; elapsed <= 35; elapsed++) {
    v.currentTime = 45 + elapsed;
    f.advance(1000);
    assert.equal(f.states.at(-1).phase, 'playing');
  }
  assert.equal(v.plays, 1);
});

test('repeated waiting cannot postpone a stalled bookmark retry or lose the MP4 position', (t) => {
  const positions = [];
  const f = fixture(t, {
    direct: true, startImmediately: true, startPosition: 45, restorePosition: true,
    reload(position) {
      positions.push(position);
      f.video.currentTime = 0;
      f.video.readyState = 0;
    },
    onFallback: () => assert.fail('should keep direct resume'),
  });
  f.controller.start();
  for (let i = 0; i < 21; ++i) {
    f.video.dispatch('waiting');
    f.advance(1000);
  }
  assert.deepEqual(positions, [45]);
  f.video.readyState = 3;
  f.video.dispatch('loadedmetadata');
  assert.equal(f.video.currentTime, 45);
  f.video.currentTime += 1;
  f.advance(500);
  assert.equal(f.states.at(-1).phase, 'playing');
  f.controller.requestPause();
  f.advance(60000);
  assert.deepEqual(positions, [45]);
});

test('empty MSE and missing reload metadata have a finite recovery budget', (t) => {
  let reloads = 0;
  const f = fixture(t, { reload() { reloads++; } });
  f.controller.start();
  f.advance(90000);
  assert.equal(reloads, 2);
  assert.equal(f.states.at(-1).phase, 'error');
});

test('late seekable ranges do not replace a saved bookmark with the opening seconds', (t) => {
  const f = fixture(t, { direct: true, startImmediately: true, startPosition: 45 });
  const v = f.video;
  v.readyState = 0;
  v.seekable = { length: 0 };
  f.controller.start();
  v.readyState = 2;
  v.dispatch('loadedmetadata');
  v.currentTime = 2;
  f.advance(2000);
  assert.equal(f.controller.canSavePosition(), false);
  assert.equal(f.states.at(-1).phase, 'loading');
  v.seekable.length = 1;
  v.dispatch('progress');
  assert.equal(v.currentTime, 45);
  assert.equal(f.controller.canSavePosition(), false);
  v.currentTime = 46;
  v.dispatch('timeupdate');
  assert.equal(f.controller.canSavePosition(), true);
  f.advance(500);
  assert.equal(f.states.at(-1).phase, 'playing');
});
