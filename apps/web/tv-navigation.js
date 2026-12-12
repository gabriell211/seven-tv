(function () {
  'use strict';
  var ua = navigator.userAgent || '',
    lg = /webOS|web0s|NetCast/i.test(ua);
  if (
    !/SevenTV Android TV|Tizen|webOS|web0s|Smart-TV|NetCast|Android TV|Google TV|AFT[A-Z0-9]+/i.test(ua)
  )
    return;
  document.addEventListener(
    'keydown',
    function (e) {
      var code = e.keyCode || e.which;
      if (code !== 461 && code !== 10009 && e.key !== 'BrowserBack' && e.key !== 'GoBack') return;
      if (e.defaultPrevented) return;
      if (window.SevenTVClosePlayer && window.SevenTVClosePlayer()) {
        e.preventDefault();
        return;
      }
      var home = document.querySelector('[data-nav="home"]');
      if (home && document.body.getAttribute('data-view') !== 'home') {
        e.preventDefault();
        home.click();
        home.focus();
        return;
      }
      if (!lg) return;
      e.preventDefault();
      if (window.webOS && typeof window.webOS.platformBack === 'function') window.webOS.platformBack();
      else window.close();
    },
    true
  );
  function nodes() {
    var scopes = document.querySelectorAll('[data-focus-scope]:not([hidden])'),
      scope = document;
    for (var i = 0; i < scopes.length; i++)
      if (!scopes[i].closest('[hidden]') && scopes[i].getClientRects().length) scope = scopes[i];
    return Array.prototype.filter.call(
      scope.querySelectorAll('a[href],button,input,select,textarea,video[controls],[tabindex="0"]'),
      function (el) {
        return (
          !el.disabled && !el.closest('[hidden]') && el.getClientRects().length > 0 && el.tabIndex >= 0
        );
      }
    );
  }
  function center(el) {
    var r = el.getBoundingClientRect();
    return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
  }
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    var code = e.keyCode || e.which,
      key = e.key,
      legacy = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'Enter' },
      media = { 415: 'play', 19: 'pause', 417: 'forward', 412: 'rewind', 413: 'stop' };
    if (media[code] && window.SevenTVRemoteMedia && window.SevenTVRemoteMedia(media[code])) {
      e.preventDefault();
      return;
    }
    if (
      !key ||
      key === 'Unidentified' ||
      key === 'Left' ||
      key === 'Right' ||
      key === 'Up' ||
      key === 'Down'
    )
      key = legacy[code] || key;
    var directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] },
      direction = directions[key];
    var active = document.activeElement;
    if (
      key === 'Enter' &&
      active &&
      active.tagName === 'VIDEO' &&
      window.SevenTVRemoteMedia &&
      window.SevenTVRemoteMedia('toggle')
    ) {
      e.preventDefault();
      return;
    }
    if (key === 'Enter' && active && !active.disabled && /^(BUTTON|A)$/.test(active.tagName)) {
      e.preventDefault();
      if (!e.repeat) active.click();
      return;
    }
    if (!direction) return;
    if (active && /^(INPUT|TEXTAREA|SELECT|VIDEO)$/.test(active.tagName)) {
      if (active.tagName === 'SELECT' || active.tagName === 'VIDEO' || active.tagName === 'TEXTAREA')
        return;
      if (active.type === 'range' && direction[0] !== 0) return;
      if (
        ['text', 'password', 'search', 'number', 'email', 'tel', 'url', ''].indexOf(active.type) >= 0 &&
        direction[0] !== 0
      )
        return;
    }
    var items = nodes();
    if (items.indexOf(active) < 0) {
      if (items[0]) {
        e.preventDefault();
        items[0].focus();
      }
      return;
    }
    var start = center(active),
      best = null,
      score = Infinity;
    items.forEach(function (item) {
      if (item === active) return;
      var c = center(item),
        dx = c.x - start.x,
        dy = c.y - start.y,
        forward = dx * direction[0] + dy * direction[1],
        cross = Math.abs(dx * direction[1] - dy * direction[0]);
      if (forward <= 1) return;
      var distance = forward + cross * 2.5;
      if (distance < score) {
        score = distance;
        best = item;
      }
    });
    if (best) {
      e.preventDefault();
      best.focus();
      try {
        best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch (err) {
        best.scrollIntoView(false);
      }
    }
  });
  if (document.activeElement === document.body) {
    var first = nodes()[0];
    if (first) first.focus();
  }
})();
