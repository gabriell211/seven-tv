(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SevenTVProgress = factory();
})(typeof window === 'undefined' ? this : window, function () {
  'use strict';
  function create(options) {
    var video = options.video,
      now = options.now || Date.now,
      // Serialize the final write of the previous episode with this one
      // without making the media request wait for the progress endpoint.
      previous = options.previous || Promise.resolve(),
      active = true,
      last = -Infinity,
      pending = null,
      inflight = null,
      handlers = {};
    function payload(ended) {
      if (options.canSave && !options.canSave()) return null;
      var p = video.currentTime,
        d = video.duration;
      if (
        !Number.isFinite(p) ||
        !Number.isFinite(d) ||
        d <= 0 ||
        d > 172800 ||
        p < 0 ||
        p > d + 1 ||
        (!ended && (options.series ? p <= 0 : p < 1))
      )
        return null;
      return { position: Math.min(p, d), duration: d, completed: !!ended };
    }
    function drain() {
      if (inflight || !pending) return inflight || previous;
      var body = pending;
      pending = null;
      inflight = previous
        .then(function () {
          return options.send(body);
        })
        .catch(function () {
          if (!pending) pending = body;
        })
        .then(function () {
          inflight = null;
          if (pending && pending !== body) return drain();
        });
      return inflight;
    }
    function flush(ended) {
      var body = payload(ended || video.ended);
      if (body) {
        pending = body;
        last = now();
      }
      return drain();
    }
    handlers.timeupdate = function () {
      if (active && now() - last >= 10000) flush(false);
    };
    handlers.pause = function () {
      if (active) flush(false);
    };
    handlers.seeked = handlers.pause;
    handlers.ended = function () {
      if (active) flush(true);
    };
    Object.keys(handlers).forEach(function (name) {
      video.addEventListener(name, handlers[name]);
    });
    function hidden() {
      if (active && options.page.visibilityState === 'hidden') flush(false);
    }
    if (options.page) options.page.addEventListener('visibilitychange', hidden);
    return {
      flush: flush,
      close: function () {
        active = false;
        Object.keys(handlers).forEach(function (name) {
          video.removeEventListener(name, handlers[name]);
        });
        if (options.page) options.page.removeEventListener('visibilitychange', hidden);
        return flush(false);
      },
    };
  }
  return { create: create };
});
