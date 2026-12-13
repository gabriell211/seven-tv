(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SevenTVVodBuffer = factory();
})(typeof window === 'undefined' ? this : window, function () {
  'use strict';
  function ahead(video) {
    try {
      for (var i = 0; i < video.buffered.length; i++)
        if (
          video.buffered.start(i) <= video.currentTime + 0.05 &&
          video.buffered.end(i) > video.currentTime
        )
          return Math.max(0, video.buffered.end(i) - video.currentTime);
    } catch (error) {}
    return 0;
  }
  function hlsOptions(live) {
    return {
      enableWorker: false,
      maxBufferLength: live ? 20 : 30,
      maxMaxBufferLength: live ? 40 : 45,
      maxBufferSize: 32 * 1024 * 1024,
      backBufferLength: live ? 10 : 15,
    };
  }
  // The TV's media pipeline may not preload anything until play() is called.
  function playbackMode(video, userAgent, type, hasMse) {
    var tv = /web[o0]s|NetCast|Tizen|Smart[- ]?TV|Android TV|Google TV|AFT[A-Z0-9]+/i.test(
      userAgent || ''
    );
    var nativeHls = ['application/vnd.apple.mpegurl', 'application/x-mpegURL'].some(function (mime) {
      try {
        return /^(maybe|probably)$/i.test(video.canPlayType(mime));
      } catch (error) {
        return false;
      }
    });
    if (type === 'mp4') return { engine: 'native', startImmediately: tv, fallback: false };
    if (type !== 'hls') return { engine: 'unsupported' };
    if (nativeHls && (tv || !hasMse))
      return { engine: 'native', startImmediately: tv, fallback: hasMse };
    return { engine: hasMse ? 'mse' : 'unsupported', startImmediately: false, fallback: false };
  }
  function create(options) {
    var video = options.video,
      now = options.now || Date.now,
      schedule = options.setTimeout || setTimeout,
      cancel = options.clearTimeout || clearTimeout;
    var direct = options.direct === true,
      nativeStart = direct && options.startImmediately === true;
    var started = false,
      advanced = false,
      attemptId = 0,
      launching = false,
      fallbackUsed = false,
      aligned = false;
    var active = true,
      wanted = true,
      pending = true,
      internalPause = false,
      failed = false,
      waitingSince = now(),
      lastMotionAt = waitingSince,
      lastTime = video.currentTime,
      seekPending = false,
      goal = 4,
      retries = 0,
      retryTimer = null,
      timer = null,
      restoring =
        Number.isFinite(options.startPosition) && options.startPosition > 0
          ? options.startPosition
          : null,
      reloading = false,
      phase = 'loading',
      handlers = {};
    function emit(next) {
      if (!active) return;
      if (next) phase = next;
      options.onState({ phase: phase, ahead: ahead(video), target: goal, retries: retries });
    }
    function pause() {
      if (!video.paused) {
        internalPause = true;
        video.pause();
      }
    }
    function fail() {
      if (!active || failed) return;
      attemptId++;
      launching = false;
      cancel(retryTimer);
      retryTimer = null;
      failed = true;
      wanted = false;
      pending = false;
      reloading = false;
      pause();
      emit('error');
    }
    function fallback() {
      if (!active || failed || started || !wanted || fallbackUsed || !options.onFallback) return false;
      fallbackUsed = true;
      attemptId++;
      launching = false;
      direct = false;
      nativeStart = false;
      reloading = false;
      pending = true;
      goal = 4;
      lastMotionAt = waitingSince = now();
      cancel(retryTimer);
      retryTimer = null;
      pause();
      emit('recovering');
      try {
        options.onFallback();
      } catch (error) {
        fail();
      }
      return true;
    }
    function attempt() {
      if (!active || failed || !wanted) return;
      var id = ++attemptId;
      pending = false;
      launching = true;
      waitingSince = now();
      function rejected(error) {
        if (!active || id !== attemptId || !wanted || failed) return;
        launching = false;
        if (error && error.name === 'NotSupportedError') {
          if (!fallback()) fail();
          return;
        }
        if (error && error.name === 'AbortError' && (reloading || pending || seekPending || video.seeking)) {
          pending = true;
          return;
        }
        if (error && error.name === 'NetworkError') {
          recover('network');
          return;
        }
        wanted = false;
        pending = false;
        emit('gesture');
      }
      try {
        var result = video.play();
        if (result && result.catch) result.catch(rejected);
      } catch (error) {
        rejected(error);
      }
    }
    function check() {
      if (!active || failed) return;
      if (video.ended) {
        wanted = false;
        pending = false;
        emit('ended');
        return;
      }
      // Some TV engines resume after a seek without a second "playing" event.
      // A seek changes currentTime even if the decoder is stuck. Sample only
      // frames advancing beyond the new baseline, never the jump itself.
      var position = video.currentTime;
      if (seekPending && video.seeking === false) {
        seekPending = false;
        lastTime = position;
      }
      if (wanted && !pending && !reloading && restoring === null && !video.paused &&
          !video.seeking && !seekPending && video.readyState >= 2 && position > lastTime) {
        lastMotionAt = now();
        advanced = true;
        started = true;
        launching = false;
        phase = 'playing';
      }
      lastTime = position;
      if (wanted && retryTimer === null && now() - lastMotionAt >= (reloading && nativeStart ? 45000 : 20000)) {
        // Keep the bookmark on the original MP4 before considering conversion.
        if (!started && !(options.restorePosition && (restoring > 0 || position > 0)) && fallback()) return;
        recover('stalled');
        return;
      }
      if (
        nativeStart &&
        pending &&
        wanted &&
        !reloading && !seekPending && !video.seeking &&
        (restoring === null || video.readyState < 1 || video.duration === 0)
      )
        attempt();
      if (!reloading && restoring !== null) {
        // On some TVs loadedmetadata precedes byte-range support. A seek
        // issued too early silently lands at zero and overwrites the bookmark.
        if (video.readyState < 1 || video.duration === 0 ||
            (restoring > 0 && video.seekable && !video.seekable.length)) {
          emit();
          return;
        }
        try {
          video.currentTime = Number.isFinite(video.duration)
            ? Math.min(restoring, Math.max(0, video.duration - 0.1))
            : restoring;
          lastTime = video.currentTime;
          restoring = null;
        } catch (error) {
          emit();
          return;
        }
      }
      if (!reloading && pending && wanted && !video.seeking && !seekPending) {
        // HLS video can start a few frames after audio. Waiting for bytes at
        // zero then deadlocks even though the first complete segment is ready.
        if (!direct && !started && !aligned && video.currentTime === 0 && video.readyState >= 1) {
          try {
            var first = video.buffered.length ? video.buffered.start(0) : 0;
            if (first > 0.05 && first < 0.5) {
              aligned = true;
              video.currentTime = first;
            }
          } catch (error) {}
        }
        var seconds = ahead(video),
          remaining = Number.isFinite(video.duration)
            ? Math.max(0, video.duration - video.currentTime)
            : Infinity;
        var target = Math.min(goal, Math.max(0.1, remaining - 0.1));
        if (
          direct
            ? nativeStart || video.readyState >= 2
            : video.readyState >= 3 &&
              (seconds >= target || (now() - waitingSince >= 8000 && seconds >= 1))
        )
          attempt();
      }
      emit();
    }
    function wait(target) {
      if (!active || !wanted) return;
      goal = target;
      pending = true;
      waitingSince = now();
      pause();
      emit(target === 4 ? 'loading' : 'buffering');
      check();
    }
    function loaded() {
      if (!active || failed || retryTimer !== null) return;
      reloading = false;
      check();
    }
    function recover(reason) {
      if (!active || failed || video.ended || retryTimer !== null) return false;
      if (retries >= 2 || !options.reload) {
        fail();
        return false;
      }
      var position = restoring === null ? video.currentTime || 0 : restoring;
      attemptId++;
      launching = false;
      retries++;
      pending = wanted;
      reloading = true;
      advanced = false;
      seekPending = false;
      goal = 8;
      pause();
      emit('recovering');
      if (options.restorePosition) restoring = position;
      retryTimer = schedule(
        function () {
          retryTimer = null;
          if (!active || failed) return;
          lastMotionAt = waitingSince = now();
          function ready() {
            if (active && !failed && retryTimer === null && nativeStart && reloading) {
              reloading = false;
              waitingSince = now();
              check();
            }
          }
          try {
            var result = options.reload(position, reason);
            if (result && typeof result.then === 'function')
              result.then(ready, function () {
                recover(reason);
              });
            else ready();
          } catch (error) {
            recover(reason);
          }
        },
        Math.min(4000, 1000 * Math.pow(2, retries - 1))
      );
      return true;
    }
    // The progress listener runs next. A restored currentTime alone does not
    // mean a new episode has actually played.
    handlers.timeupdate = function () {
      if (!advanced) check();
    };
    handlers.loadedmetadata = loaded;
    handlers.progress = check;
    handlers.canplay = check;
    handlers.canplaythrough = check;
    handlers.durationchange = check;
    handlers.play = function () {
      if (!active || failed || !wanted) return;
      if (pending) check();
    };
    handlers.playing = function () {
      if (!active || failed) return;
      if (!wanted) {
        pause();
        return;
      }
      if (reloading || restoring !== null || seekPending || video.seeking) return;
      if (pending) {
        pause();
        check();
      } else {
        started = true;
        launching = false;
        emit('playing');
      }
    };
    handlers.pause = function () {
      if (!active) return;
      if (internalPause) {
        internalPause = false;
        return;
      }
      if (video.error || reloading || launching) return;
      attemptId++;
      wanted = false;
      pending = false;
      if (retryTimer !== null) {
        cancel(retryTimer);
        retryTimer = null;
        reloading = false;
      }
      emit('paused');
    };
    handlers.waiting = function () {
      if (direct) {
        if (wanted && !failed && !reloading) emit('buffering');
      } else wait(8);
    };
    handlers.seeking = function () {
      if (!seekPending) lastMotionAt = now();
      seekPending = true;
      if (wanted && !reloading) {
        if (direct) emit('buffering');
        else wait(4);
      }
    };
    handlers.seeked = function () {
      seekPending = false;
      lastTime = video.currentTime;
      check();
    };
    handlers.ended = function () {
      wanted = false;
      pending = false;
      emit('ended');
    };
    handlers.error = function () {
      if (!active || failed || !video.error) return;
      var code = video.error.code;
      if (code === 2) recover('network');
      else if ((code !== 3 && code !== 4) || !fallback()) fail();
    };
    Object.keys(handlers).forEach(function (name) {
      video.addEventListener(name, handlers[name]);
    });
    video.preload = 'auto';
    function tick() {
      if (!active) return;
      check();
      if (active && !failed) timer = schedule(tick, 500);
    }
    function requestPause() {
      if (!active || failed) return;
      attemptId++;
      launching = false;
      wanted = false;
      pending = false;
      pause();
      emit('paused');
    }
    function requestPlay() {
      if (!active || failed || launching) return;
      lastMotionAt = now();
      wanted = true;
      if (reloading) {
        pending = true;
        emit('recovering');
        return;
      }
      attempt();
    }
    return {
      canSavePosition: function () {
        return active && advanced && !reloading && restoring === null && !video.seeking;
      },
      wantsPlayback: function () {
        return active && wanted && !video.ended;
      },
      requestPause: requestPause,
      requestPlay: requestPlay,
      start: function () {
        if (timer === null) {
          emit('loading');
          tick();
        }
      },
      check: check,
      loaded: loaded,
      recover: recover,
      fail: fail,
      dispose: function () {
        active = false;
        if (timer !== null) cancel(timer);
        if (retryTimer !== null) cancel(retryTimer);
        Object.keys(handlers).forEach(function (name) {
          video.removeEventListener(name, handlers[name]);
        });
      },
    };
  }
  return { ahead: ahead, hlsOptions: hlsOptions, playbackMode: playbackMode, create: create };
});
