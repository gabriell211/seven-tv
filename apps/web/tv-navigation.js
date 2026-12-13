(function () {
  'use strict';
  var ua = navigator.userAgent || '',
    lg = /webOS|web0s|NetCast/i.test(ua);
  if (!/SevenTV Android TV|Tizen|webOS|web0s|Smart-TV|NetCast|Android TV|Google TV|AFT[A-Z0-9]+/i.test(ua)) {
    // Touch and mouse users still need a way out without a remote's Back key.
    var stop = document.querySelector('#vod-stop');
    if (stop) stop.hidden = false;
    return;
  }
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
      var home = document.querySelector('#header-home');
      if (home && !home.hidden) {
        e.preventDefault();
        home.click();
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
        return !el.disabled && !el.closest('[hidden]') && el.getClientRects().length > 0 && el.tabIndex >= 0;
      }
    );
  }
  function center(el) {
    var r = el.getBoundingClientRect();
    return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
  }
  // Cards and category buttons have different heights. Stay in the same column
  // even when an off-screen button in an adjacent pane is geometrically closer.
  function catalogTarget(active, key) {
    var view = document.body.getAttribute('data-view');
    if (view === 'live' || view === 'sports') {
      var row = active.closest('.guide-row');
      if (row) {
        if (key === 'ArrowUp') return row.previousElementSibling || document.getElementById('live-toggle');
        if (key === 'ArrowDown') return row.nextElementSibling || row;
        if (key === 'ArrowLeft') return document.querySelector('.channel-card[aria-pressed=true]') || row;
        return row;
      }
      if (key === 'ArrowDown' && active.closest('.live-control-row') && !active.closest('[data-focus-scope]')) {
        var first = document.querySelector('#live-programming:not([hidden]) .guide-row');
        if (first) return first;
      }
    }
    if (window.innerWidth <= 800 || window.innerHeight <= 520 || active.closest('[data-focus-scope]'))
      return null;
    if (view === 'home') {
      if (active.closest('.primary-menu')) {
        if (key === 'ArrowRight')
          return document.querySelector('.hero-actions .primary') || document.querySelector('.home-card');
        if (key === 'ArrowDown') return active.nextElementSibling || active;
        if (key === 'ArrowUp') return active.previousElementSibling || document.querySelector('.brand');
      }
      if (active.closest('.home-card')) {
        if (key === 'ArrowRight') return active.nextElementSibling || active;
        if (key === 'ArrowLeft' && active.previousElementSibling) return active.previousElementSibling;
      }
      if (
        key === 'ArrowLeft' &&
        (active.closest('.hero-arrow.left') || active.closest('.home-card:first-child'))
      )
        return document.querySelector('.primary-menu [data-nav=home]');
      return null;
    }
    if (!/^(movies|series|live|sports|kids)$/.test(view)) return null;
    var live = view === 'live' || view === 'sports';
    function selectedCard() {
      return (
        document.querySelector('#results .tv-card[aria-pressed=true]') ||
        document.querySelector('#results .tv-card')
      );
    }
    function category() {
      return document.querySelector('#category-list button[aria-pressed=true]');
    }
    if (active.id === 'header-home' && key === 'ArrowDown') return category() || selectedCard();
    if (active.closest('#category-list')) {
      if (key === 'ArrowLeft') return document.getElementById('header-home');
      if (key === 'ArrowRight') return selectedCard() || document.getElementById('q');
      if (key === 'ArrowDown') return active.nextElementSibling || active;
      if (key === 'ArrowUp') return active.previousElementSibling || document.getElementById('header-home');
    }
    if (live && active.id === 'q' && key === 'ArrowDown') return selectedCard();
    if (active.closest('.details-inline .primary') && key === 'ArrowLeft') return selectedCard();
    var entry = live ? active.closest('.channel-entry') : active.closest('#results .poster-card');
    if (!entry) return null;
    var cards = entry.parentNode.children,
      index = Array.prototype.indexOf.call(cards, entry),
      columns = 1;
    function cardAt(i) {
      if (!cards[i]) return null;
      return live ? cards[i].querySelector('.channel-card') : cards[i];
    }
    while (columns < cards.length && cards[columns].offsetTop === cards[0].offsetTop) columns++;
    if (key === 'ArrowLeft') {
      if (active.classList.contains('channel-favorite')) return cardAt(index);
      return index % columns ? cardAt(index - 1) : category();
    }
    if (key === 'ArrowRight') {
      var heart = entry.querySelector('.channel-favorite:not(:disabled)');
      if (heart && active !== heart) return heart;
      if ((index + 1) % columns && cards[index + 1]) return cardAt(index + 1);
      if (live) return document.querySelector('#player-panel:not([hidden]) #live-toggle') || active;
      return document.querySelector('.details-inline .primary') || active;
    }
    if (key === 'ArrowUp')
      return (
        cardAt(index - columns) ||
        document.querySelector(
          live || view === 'kids' ? '#q' : '#vod-modes > div:first-child [aria-pressed=true]'
        )
      );
    if (index - (index % columns) + columns < cards.length)
      return cardAt(Math.min(index + columns, cards.length - 1));
    return (
      document.querySelector('#pagination:not([hidden]) #next:not(:disabled)') ||
      document.querySelector('#pagination:not([hidden]) button:not(:disabled)') ||
      active
    );
  }
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    var code = e.keyCode || e.which,
      key = e.key,
      legacy = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'Enter' },
      media = { 415: 'play', 19: 'pause', 417: 'forward', 412: 'rewind', 413: 'stop' };
    if (key === 'MediaTrackNext' && !e.repeat && window.SevenTVRemoteMedia &&
        window.SevenTVRemoteMedia('next')) {
      e.preventDefault();
      return;
    }
    if (media[code] && window.SevenTVRemoteMedia && window.SevenTVRemoteMedia(media[code])) {
      e.preventDefault();
      return;
    }
    if (!key || key === 'Unidentified' || key === 'Left' || key === 'Right' || key === 'Up' || key === 'Down')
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
      if (active.tagName === 'SELECT' || active.tagName === 'VIDEO' || active.tagName === 'TEXTAREA') return;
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
    var target = catalogTarget(active, key);
    if (target && items.indexOf(target) < 0) target = null;
    var start = center(active),
      best = target,
      score = Infinity;
    if (!target)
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
    var first = document.querySelector('.primary-menu [data-nav=home]') || nodes()[0];
    if (first) first.focus();
  }
})();
