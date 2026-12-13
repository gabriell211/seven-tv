(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SevenTVLibrary = factory();
})(typeof window === 'undefined' ? this : window, function () {
  'use strict';
  // Keep the original title and category keys intact for filtering and playback.
  function categoryName(raw) {
    var value = (raw || '').trim();
    return (
      value
        .replace(/^(?:(?:filmes?|s[ée]ries?|canais)\s*[|:»–-]+\s*|[✨⭐★✦✧✩✰🌟●•\uFE0F\s])+/iu, '')
        .trim() || value
    );
  }
  function captionFor(item) {
    var title = item.title || '',
      year = title.match(/\s+\(((?:19|20)\d{2})\)\s*$/);
    return {
      title: year ? title.slice(0, year.index) : title,
      year: year ? year[1] : '',
      category: categoryName(item.category),
    };
  }
  // All library views share a single request owner. Even a late JSON parse must respect cancellation.
  function createRequests(read, timeout) {
    var current = null,
      poll = null;
    function cancel() {
      clearTimeout(poll);
      poll = null;
      if (!current) return;
      var stale = current;
      current = null;
      clearTimeout(stale.timer);
      stale.controller.abort();
    }
    function run(url, render, fail, retries) {
      cancel();
      var task = { controller: new AbortController() };
      current = task;
      function recover(error) {
        if (current !== task) return;
        cancel();
        if (retries > 0 && (error.message === 'timeout' || error.message === 'temporary' || error.name === 'TypeError')) {
          poll = setTimeout(function () {
            run(url, render, fail, retries - 1);
          }, 1000);
        } else fail(error);
      }
      task.timer = setTimeout(function () {
        recover(new Error('timeout'));
      }, timeout || 20000);
      function repeat(callback, delay) {
        if (task === current)
          poll = setTimeout(function () {
            if (task === current) callback();
          }, delay);
      }
      return Promise.resolve()
        .then(function () {
          if (current === task)
            return read(url, {
              credentials: 'same-origin',
              cache: 'no-store',
              signal: task.controller.signal,
            });
        })
        .then(function (response) {
          if (current !== task) return;
          if (response.status >= 500 || response.status === 408 || response.status === 429) throw Error('temporary');
          if (!response.ok) throw Error(response.status === 401 ? 'session' : 'request');
          return response.json();
        })
        .then(function (data) {
          if (current === task) render(data, repeat);
        })
        .catch(function (error) {
          recover(error);
        })
        .then(function () {
          clearTimeout(task.timer);
          if (current === task && !poll) current = null;
        });
    }
    return { run: run, cancel: cancel };
  }
  function readMode(section, fallback) {
    try {
      var mode = localStorage.getItem('seven.tv.layout.' + section);
      if (mode === 'grid' || mode === 'list') return mode;
    } catch (e) {}
    return fallback;
  }
  function writeMode(section, value) {
    try {
      localStorage.setItem('seven.tv.layout.' + section, value);
    } catch (e) {}
  }
  function create(options) {
    var nodes = options.nodes,
      el = options.el,
      play = options.play,
      closePlayer = options.closePlayer,
      favoritePending = options.favoritePending,
      toggleChannelFavorite = options.toggleChannelFavorite;
    var menu = document.querySelector('.primary-menu'),
      sidebar = menu.parentNode,
      view = 'home',
      collection = '',
      kind = '',
      query = '',
      category = '',
      series = '',
      cursor = '',
      history = [],
      nextCursor = null,
      groupsKind = null,
      previewCollapsed = false,
      focusAfterPage = false;
    var liveMode = readMode('live', 'list'),
      vodMode = readMode('vod', 'grid');
    var requests = createRequests(function (url, init) {
      if (url !== '/api/provider/home' || !options.beforeHome) return window.fetch(url, init);
      return options.beforeHome().then(function () { return window.fetch(url, init); });
    });
    var names = { live: 'Canais ao vivo', movies: 'Filmes', series: 'Séries' };
    [
      'library-retry',
      'clear-query',
      'search-scopes',
      'pagination',
      'settings-reset',
      'settings-feedback',
    ].forEach(function (id) {
      nodes[id] = document.getElementById(id);
    });
    function setScope(scope) {
      kind = scope;
      Array.prototype.forEach.call(nodes['search-scopes'].querySelectorAll('button'), function (button) {
        button.setAttribute('aria-pressed', String(scope === button.getAttribute('data-scope')));
      });
    }
    function restoreFocus() {
      var target =
        nodes.results.querySelector('.tv-card[aria-pressed=true]') || nodes.results.querySelector('.tv-card');
      if (!target || !target.getClientRects().length) {
        target =
          view === 'home'
            ? menu.querySelector('[data-nav="home"]')
            : nodes['category-list'].querySelector('[aria-pressed=true]') || nodes['header-home'];
      }
      target.focus();
    }
    function saved(key, enabled) {
      if (!enabled && collection === key) {
        groupsKind = null;
        reset();
      }
    }
    function back() {
      if (!nodes['header-notices'].hidden) {
        nodes['header-bell'].click();
        nodes['header-bell'].focus();
        return true;
      }
      if (view === 'home') return false;
      if (query || nodes.q.value) {
        nodes['clear-query'].click();
        return true;
      }
      if (series) {
        nodes['back-series'].click();
        return true;
      }
      if (history.length && !nodes.prev.disabled) {
        nodes.prev.click();
        return true;
      }
      navigate('home');
      return true;
    }
    function isLiveView() {
      return view === 'live' || view === 'sports';
    }
    function updateLiveModes() {
      var live = isLiveView();
      nodes['live-modes'].hidden = !live;
      var feed = nodes.results.parentNode;
      if (live) {
        if (nodes.search.parentNode !== feed) feed.insertBefore(nodes.search, nodes.results);
        nodes.q.placeholder = 'Buscar canal na lista...';
      } else {
        if (nodes.search.parentNode !== nodes['content-toolbar'])
          nodes['content-toolbar'].insertBefore(nodes.search, nodes['live-modes']);
        nodes.q.placeholder = 'Buscar na sua biblioteca';
      }
      document.body.setAttribute('data-live-mode', liveMode);
      nodes['live-list'].setAttribute('aria-pressed', String(liveMode === 'list'));
      nodes['live-grid'].setAttribute('aria-pressed', String(liveMode === 'grid'));
      nodes['live-favorites'].hidden = view !== 'live';
      nodes['live-favorites'].setAttribute('aria-pressed', String(collection === 'favorites'));
    }
    function isVodCatalog() {
      return view === 'movies' || view === 'series';
    }
    function updateVodModes() {
      var enabled = isVodCatalog();
      nodes['vod-modes'].hidden = !enabled;
      document.body.classList.toggle('vod-library', enabled);
      document.body.setAttribute('data-vod-mode', vodMode);
      ['all', 'favorites', 'watchlist'].forEach(function (key) {
        nodes['vod-' + key].setAttribute('aria-pressed', String(collection === (key === 'all' ? '' : key)));
      });
      ['grid', 'list'].forEach(function (key) {
        nodes['vod-' + key].setAttribute('aria-pressed', String(vodMode === key));
      });
      if (enabled) {
        nodes['vod-all'].textContent = view === 'series' ? 'Todas' : 'Todos';
        nodes.q.placeholder = view === 'series' ? 'Buscar série...' : 'Buscar filme...';
        var modes = nodes['vod-modes'];
        if (nodes.search.parentNode !== modes) modes.insertBefore(nodes.search, modes.lastElementChild);
      }
    }
    function renderGroups(groups, counts) {
      var categoryCounts = new Map(
        ((counts && counts.groups) || []).map(function (row) {
          return [row.category, row.count];
        })
      );
      nodes.category.textContent = '';
      nodes['category-list'].textContent = '';
      var allLabel =
        kind === 'live'
          ? 'Todos os canais'
          : kind === 'movies'
            ? 'Todos os filmes'
            : kind === 'series'
              ? 'Todas as séries'
              : 'Todas as categorias';
      var all = el('option', allLabel);
      all.value = '';
      nodes.category.appendChild(all);
      function add(value, label) {
        var button = el('button', label);
        button.type = 'button';
        if (isVodCatalog() || isLiveView()) {
          button.textContent = '';
          button.title = label;
          button.appendChild(el('span', label));
          var total = value ? categoryCounts.get(value) : counts && counts.total;
          if (Number.isFinite(total)) {
            var badge = el('small', total.toLocaleString('pt-BR'));
            badge.className = 'category-count';
            button.appendChild(badge);
          }
        }
        button.setAttribute('aria-pressed', String(category === value));
        button.onclick = function () {
          category = value;
          nodes.category.value = value;
          updateCategory();
          reset();
        };
        button.setAttribute('data-category', value);
        nodes['category-list'].appendChild(button);
      }
      add('', allLabel);
      groups.forEach(function (group) {
        var label = categoryName(group);
        var option = el('option', label);
        option.value = group;
        nodes.category.appendChild(option);
        add(group, label);
      });
      nodes.category.value = category;
    }
    function updateCategory() {
      Array.prototype.forEach.call(nodes['category-list'].querySelectorAll('button'), function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-category') === category));
      });
    }
    function reset() {
      focusAfterPage = false;
      nodes.results.parentNode.scrollTop = 0;
      window.SevenTVUI.dismissDetails(false);
      cursor = '';
      history = [];
      nextCursor = null;
      load();
    }
    function bindCatalogCard(button, item) {
      function preview(focusPrimary) {
        if (previewCollapsed && !focusPrimary) return;
        previewCollapsed = false;
        window.SevenTVUI.showDetails(
          item,
          {
            inline: isVodCatalog(),
            caption: isVodCatalog() ? captionFor(item) : null,
            collapse: function () {
              previewCollapsed = true;
            },
            saved: function (key, value) {
              saved(key, value);
            },
            playEpisode: function (ep, source, fromStart) {
              play(ep, source, fromStart);
            },
            open: function () {
              if (item.episodeCount && item.seriesTitle && !series) {
                series = item.seriesTitle;
                nodes['section-title'].textContent = series;
                nodes['back-series'].hidden = false;
                reset();
              } else play(item, button);
            },
          },
          button,
          !!focusPrimary
        );
      }
      button.onclick = function () {
        if (item.kind === 'live') {
          play(item, button);
          return;
        }
        preview(true);
      };
      if (isVodCatalog() && item.kind !== 'live')
        button.addEventListener('focus', function () {
          if (nodes['player-panel'].hidden && !window.SevenTVUI.isRestoringDetailsFocus()) preview(false);
        });
      return preview;
    }
    // Poll the lightweight account state. Rebuilding a large gallery on each tick
    // would interrupt the remote control and keep the database unnecessarily busy.
    function watchImport(snapshot, repeat) {
      function check() {
        requests.run('/api/provider/me', function (account, schedule) {
          var changed = account.state !== 'loading' || account.total !== snapshot.total;
          var modal = document.querySelector('[data-focus-scope]:not([hidden])');
          if (changed && !modal && !options.current()) {
            groupsKind = null;
            load();
          } else schedule(check, snapshot.total ? 4000 : 1200);
        }, fail, 3);
      }
      repeat(check, snapshot.total ? 4000 : 1200);
    }
    function loadCatalog() {
      previewCollapsed = false;
      window.SevenTVUI.dismissDetails(false);
      nodes.prev.disabled = true;
      nodes.next.disabled = true;
      nodes.pagination.hidden = true;
      nodes.results.textContent = '';
      if (view === 'search' && !query) {
        finish('Digite um nome para pesquisar na sua biblioteca.');
        return;
      }
      var wantsGroups = !nodes['category-list'].hidden && groupsKind !== kind;
      var params = new URLSearchParams({
        kind: kind,
        query: query,
        category: category,
        cursor: cursor,
        series: series,
        collection: collection,
        groups: wantsGroups ? '1' : '0',
      });
      if (view === 'search' && !kind) params.set('groupSeries', '1');
      if (isVodCatalog()) params.set('counts', '1');
      return requests.run(
        '/api/provider/catalog?' + params.toString(),
        function (data, repeat) {
          if (!Array.isArray(data.items)) throw Error('catalog');
          if (data.state === 'loading') {
            watchImport(data, repeat);
            if (!data.items.length) {
              nodes.status.textContent = 'Os títulos desta seção aparecerão automaticamente.';
              return;
            }
          }
          if (data.state === 'error' && !data.items.length) throw Error('catalog');
          if (data.groups && wantsGroups) {
            groupsKind = kind;
            renderGroups(data.groups, data.categoryCounts);
          }
          var firstPreview = null,
            playingItem = options.current(),
            fragment = document.createDocumentFragment();
          data.items.forEach(function (item) {
            var button = el('button', '');
            button.type = 'button';
            button.className = 'tv-card ' + (item.kind === 'live' ? 'channel-card' : 'poster-card');
            var artwork = window.SevenTVUI.image(item);
            button.appendChild(artwork);
            var caption = el('span', '');
            caption.className = 'card-caption';
            if (item.kind !== 'live' || !isLiveView())
              caption.appendChild(
                el(
                  'span',
                  { movies: 'Filme', live: 'Canal', series: item.episodeCount ? 'Série' : 'Episódio' }[
                    item.kind
                  ]
                )
              ).className = 'kind';
            if (isVodCatalog()) {
              var display = captionFor(item);
              button.title = item.title;
              caption.appendChild(el('strong', display.title));
              caption.appendChild(el('small', [display.year, display.category].filter(Boolean).join(' · ')));
            } else {
              caption.appendChild(el('strong', item.title));
              caption.appendChild(el('small', categoryName(item.category)));
            }
            if (item.episodeCount && !series) {
              var count = el(
                'span',
                item.seasonCount
                  ? item.seasonCount + (item.seasonCount === 1 ? ' temporada' : ' temporadas')
                  : item.episodeCount + (item.episodeCount === 1 ? ' episódio' : ' episódios')
              );
              count.className = 'vod-episode-count';
              artwork.appendChild(count);
            }
            button.appendChild(caption);
            if (isVodCatalog()) button.setAttribute('aria-pressed', 'false');
            var preview = bindCatalogCard(button, item);
            if (!firstPreview && item.kind !== 'live') firstPreview = preview;
            if (item.kind === 'live' && isLiveView()) {
              button.setAttribute('data-channel-id', item.id);
              button.setAttribute('aria-pressed', String(!!playingItem && playingItem.id === item.id));
              var liveBadge = el('span', '');
              liveBadge.className = 'channel-live-badge';
              liveBadge.hidden = true;
              liveBadge.setAttribute('data-live-state', 'unknown');
              button.appendChild(liveBadge);
              var entry = el('div', '');
              entry.className = 'channel-entry';
              entry.appendChild(button);
              var favorite = el('button', item.favorite ? '♥' : '♡');
              favorite.type = 'button';
              favorite.className = 'channel-favorite';
              favorite.setAttribute('data-channel-favorite', item.id);
              favorite.setAttribute('aria-pressed', String(!!item.favorite));
              favorite.setAttribute('aria-label', 'Favoritar ' + item.title);
              favorite.disabled = favoritePending.has(item.id);
              favorite.onclick = function () {
                toggleChannelFavorite(item.id, favorite);
              };
              entry.appendChild(favorite);
              fragment.appendChild(entry);
            } else fragment.appendChild(button);
          });

          nodes.results.appendChild(fragment);
          nextCursor = data.next;
          nodes.prev.disabled = !history.length;
          nodes.next.disabled = !nextCursor;
          nodes.pagination.hidden = !history.length && !nextCursor;
          nodes.page.textContent = 'Página ' + (history.length + 1);
          var empty = query
            ? 'Nenhum resultado para “' + query + '”.'
            : collection === 'favorites'
              ? 'Nenhum favorito nesta seleção.'
              : collection === 'watchlist'
                ? 'Sua lista está vazia. Adicione um título para vê-lo aqui.'
                : 'Nenhum título nesta categoria.';
          finish(data.items.length ? '' : empty);
          if (isVodCatalog() && firstPreview && nodes['player-panel'].hidden) firstPreview(false);
          if (
            (focusAfterPage && (nodes['player-panel'].hidden || isLiveView())) ||
            (window.innerWidth > 800 &&
              document.activeElement === nodes['header-home'] &&
              nodes['player-panel'].hidden)
          )
            restoreFocus();
          focusAfterPage = false;
        },
        fail
      );
    }
    function finish(text) {
      nodes.status.textContent = text;
      nodes.results.setAttribute('aria-busy', 'false');
      nodes['home-view'].setAttribute('aria-busy', 'false');
    }
    function fail(error) {
      if (error.message === 'session') {
        location.replace('acesso.html');
        return;
      }
      if (view === 'home' && nodes['home-view'].querySelector('.first-library-progress'))
        nodes['home-view'].textContent = '';
      finish('Não foi possível abrir a biblioteca. Confira sua conexão.');
      nodes['library-retry'].hidden = false;
      if (focusAfterPage || document.activeElement === document.body) nodes['library-retry'].focus();
      focusAfterPage = false;
    }
    function load() {
      requests.cancel();
      finish('');
      nodes['library-retry'].hidden = true;
      nodes['clear-query'].hidden = !nodes.q.value;
      if (view === 'settings') {
        nodes['settings-feedback'].textContent = '';
        return;
      }
      if (view === 'home') {
        nodes['home-view'].setAttribute('aria-busy', 'true');
        return loadHome();
      }
      nodes.results.setAttribute('aria-busy', 'true');
      return loadCatalog();
    }
    function playHomeEpisode(episode, source, fromStart) {
      navigate('series', { series: episode.seriesTitle });
      play(episode, source, fromStart);
    }
    function openHomeItem(item, button) {
      if (item.episodeCount && item.seriesTitle) {
        window.SevenTVUI.showDetails(
          item,
          {
            playEpisode: playHomeEpisode,
            open: function () {
              navigate('series', { series: item.seriesTitle });
            },
          },
          button,
          true
        );
        return;
      }
      navigate(
        item.kind === 'live' ? 'live' : item.kind === 'series' ? 'series' : 'movies',
        item.kind === 'series' ? { series: item.seriesTitle || '' } : {}
      );
      play(item, button);
    }
    function loadHome() {
      if (!nodes['home-view'].firstChild) {
        window.SevenTVUI.renderHome({state:'loading',counts:{},total:0,movies:[],series:[],channels:[]}, {});
      }
      return requests.run(
        '/api/provider/home',
        function (data, repeat) {
          var loading = data.state === 'loading';
          if (data.state === 'error' && !data.total) {
            nodes['home-view'].textContent = '';
            throw Error('home');
          }
          nodes['header-notices'].textContent = loading
            ? 'A biblioteca está sendo atualizada.'
            : data.state === 'error'
              ? 'A última atualização falhou.'
              : 'Biblioteca conectada.';
          window.SevenTVUI.renderHome(data, {
            open: openHomeItem,
            captionFor: captionFor,
            navigate: navigate,
            playEpisode: playHomeEpisode,
          });
          if (loading) watchImport(data, repeat);
          else finish('');
        },
        fail,
        3
      );
    }
    function navigate(next, options) {
      var previousView = view;
      requests.cancel();
      options = options || {};
      window.SevenTVUI.dismissDetails(false);
      closePlayer();
      view = next;
      kind =
        next === 'search' ||
        next === 'home' ||
        next === 'settings' ||
        next === 'favorites' ||
        next === 'watchlist'
          ? ''
          : next === 'kids'
            ? 'movies'
            : next === 'sports'
              ? 'live'
              : next;
      collection = ['kids', 'sports', 'favorites', 'watchlist'].indexOf(next) >= 0 ? next : '';
      series = options.series || '';
      query = '';
      category = '';
      cursor = '';
      history = [];
      groupsKind = null;
      nextCursor = null;
      focusAfterPage = false;
      nodes.q.value = '';
      nodes.category.textContent = '';
      nodes['category-list'].textContent = '';
      nodes['header-notices'].hidden = true;
      nodes['header-bell'].setAttribute('aria-expanded', 'false');
      document.body.setAttribute('data-view', view);
      document.body.setAttribute('data-layout', kind === 'live' ? 'live' : view === 'home' ? 'home' : 'vod');
      nodes['home-view'].hidden = view !== 'home';
      nodes['catalog-view'].hidden = view === 'home' || view === 'settings';
      nodes['content-toolbar'].hidden = view === 'home' || view === 'settings';
      nodes['settings-view'].hidden = view !== 'settings';
      var genres = ['live', 'movies', 'series', 'kids', 'sports'].indexOf(view) >= 0;
      menu.hidden = view !== 'home';
      sidebar.hidden = !genres && view !== 'home';
      nodes['header-home'].hidden = view === 'home';
      document.body.classList.toggle('with-categories', genres);
      nodes['category-heading'].hidden = !genres;
      nodes['category-list'].hidden = !genres;
      if (genres) {
        var categoryLabel = {
          live: 'Categorias',
          movies: 'Categorias',
          series: 'Categorias',
          kids: 'Categorias infantis',
          sports: 'Categorias',
        }[view];
        nodes['category-heading'].textContent = categoryLabel;
        nodes['category-list'].setAttribute('aria-label', categoryLabel);
        nodes['category-list'].scrollTop = 0;
      }
      nodes['section-title'].textContent =
        series ||
        {
          search: 'Buscar',
          live: 'Canais ao vivo',
          movies: 'Filmes',
          series: 'Séries',
          kids: 'Infantil',
          sports: 'Esportes',
          favorites: 'Favoritos',
          watchlist: 'Minha Lista',
        }[view] ||
        'Sua biblioteca';
      nodes['back-series'].hidden = !series;
      nodes['preview-placeholder'].hidden = kind !== 'live';
      updateLiveModes();
      updateVodModes();
      nodes['search-scopes'].hidden = view !== 'search';
      nodes.category.hidden = !genres;
      if (view === 'search') {
        nodes.q.placeholder = 'Buscar canal, filme ou série';
        setScope('');
      }
      window.scrollTo(0, 0);
      nodes.results.parentNode.scrollTop = 0;
      nodes['home-view'].parentNode.scrollTop = 0;
      if (view === 'home') {
        var previousButton = menu.querySelector('[data-nav="' + previousView + '"]');
        (previousButton || menu.querySelector('[data-nav="home"]')).focus();
      } else if (view === 'search') nodes.q.focus();
      else if (view === 'settings') nodes['settings-reset'].focus();
      else nodes['header-home'].focus();
      load();
    }
    document.querySelector('.brand').onclick = nodes['header-home'].onclick = function (event) {
      event.preventDefault();
      navigate('home');
    };
    Array.prototype.forEach.call(menu.querySelectorAll('[data-nav]'), function (button) {
      button.onclick = function () {
        navigate(button.getAttribute('data-nav'));
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-icon]'), function (node) {
      node.appendChild(window.SevenTVUI.icon(node.getAttribute('data-icon')));
    });
    nodes['live-list'].onclick = function () {
      liveMode = 'list';
      writeMode('live', liveMode);
      updateLiveModes();
    };
    nodes['live-grid'].onclick = function () {
      liveMode = 'grid';
      writeMode('live', liveMode);
      updateLiveModes();
    };
    nodes['live-favorites'].onclick = function () {
      if (view !== 'live') return;
      collection = collection === 'favorites' ? '' : 'favorites';
      category = '';
      groupsKind = null;
      updateLiveModes();
      reset();
    };
    ['grid', 'list'].forEach(function (mode) {
      nodes['vod-' + mode].onclick = function () {
        vodMode = mode;
        writeMode('vod', vodMode);
        updateVodModes();
        var current = nodes.results.querySelector('[aria-pressed=true]');
        if (current) current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      };
    });
    ['all', 'favorites', 'watchlist'].forEach(function (key) {
      nodes['vod-' + key].onclick = function () {
        if (!isVodCatalog()) return;
        collection = key === 'all' ? '' : key;
        category = '';
        groupsKind = null;
        nodes.category.value = '';
        updateVodModes();
        reset();
      };
    });
    nodes['header-search'].onclick = function () {
      if (view !== 'search') navigate('search');
      nodes.q.focus();
    };
    nodes['header-bell'].onclick = function () {
      nodes['header-notices'].hidden = !nodes['header-notices'].hidden;
      nodes['header-bell'].setAttribute('aria-expanded', String(!nodes['header-notices'].hidden));
    };
    nodes['header-user'].onclick = function () {
      navigate('settings');
    };
    nodes['settings-logout'].onclick = function () {
      nodes.logout.click();
    };
    nodes.search.onsubmit = function (event) {
      event.preventDefault();
      query = nodes.q.value.trim();
      nodes.q.value = query;
      category = nodes.category.value;
      updateCategory();
      reset();
    };
    nodes.category.onchange = function () {
      category = nodes.category.value;
      updateCategory();
      reset();
    };
    nodes['back-series'].onclick = function () {
      series = '';
      nodes['back-series'].hidden = true;
      nodes['section-title'].textContent = names[kind];
      reset();
    };
    nodes.prev.onclick = function () {
      if (!history.length) return;
      window.SevenTVUI.dismissDetails(false);
      focusAfterPage = true;
      cursor = history.pop();
      load();
    };
    nodes.next.onclick = function () {
      if (!nextCursor) return;
      window.SevenTVUI.dismissDetails(false);
      focusAfterPage = true;
      history.push(cursor);
      cursor = nextCursor;
      load();
    };

    nodes.q.oninput = function () {
      nodes['clear-query'].hidden = !nodes.q.value && !query;
    };
    nodes['clear-query'].onclick = function () {
      nodes.q.value = query = '';
      reset();
      nodes.q.focus();
    };
    nodes['library-retry'].onclick = function () {
      focusAfterPage = view !== 'home';
      load();
      if (view === 'home') restoreFocus();
    };
    nodes['settings-reset'].onclick = function () {
      liveMode = 'list';
      vodMode = 'grid';
      writeMode('live', liveMode);
      writeMode('vod', vodMode);
      nodes['settings-feedback'].textContent = 'Canais em lista e filmes e séries em grade.';
    };
    Array.prototype.forEach.call(nodes['search-scopes'].querySelectorAll('button'), function (button) {
      button.onclick = function () {
        setScope(button.getAttribute('data-scope'));
        query = nodes.q.value.trim();
        reset();
      };
    });
    return {
      back: back,
      saved: saved,
      cancel: requests.cancel,
      reload: load,
      restoreFocus: restoreFocus,
    };
  }
  return { create: create, createRequests: createRequests, captionFor: captionFor };
});
