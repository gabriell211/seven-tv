(function () {
  'use strict';
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function image(item, cls, eager) {
    var box = el('span', '', cls || 'artwork'),
      fallback = el('span', item.kind === 'live' ? '▣' : '7', 'artwork-fallback');
    if (item.kind !== 'live') {
      fallback.textContent = '';
      fallback.classList.add('poster-fallback');
      fallback.appendChild(el('strong', item.seriesTitle || item.title || 'Seven TV'));
      fallback.appendChild(el('small', 'SEVEN TV'));
    } else fallback.appendChild(el('small', 'SEVEN TV'));
    box.appendChild(fallback);
    if (
      typeof item.artwork === 'string' &&
      /^\/api\/provider\/items\/[a-f0-9-]{36}\/art$/.test(item.artwork)
    ) {
      var img = el('img');
      img.alt = '';
      img.loading = eager ? 'eager' : 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.onload = function () {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) fallback.hidden = true;
        else {
          img.remove();
          fallback.hidden = false;
        }
      };
      img.onerror = function () {
        img.remove();
        fallback.hidden = false;
      };
      img.src = item.artwork;
      box.appendChild(img);
    }
    return box;
  }
  var paths = {
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    list: 'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13',
    check: 'M4 12l5 5L20 6',
    home: 'M3 10 12 3l9 7v10H5V10m4 10v-7h6v7',
    live: 'M4 6h16v13H4zM8 2l4 4 4-4',
    movies: 'M3 8h18v13H3zM3 8l-1-4 18-3 1 5M7 3l3 4m4-5 3 4',
    series: 'M3 4h18v14H3zM8 22h8m-4-4v4',
    kids: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M8 9h.01M16 9h.01M7 14q5 6 10 0',
    sports: 'M7 2h10v8q0 6-5 6t-5-6zM7 4H3v4q0 5 5 5m9-9h4v4q0 5-5 5m-4 3v5m-5 0h10',
    favorites: 'M12 21 3 12C-3 4 7-1 12 6 17-1 27 4 21 12z',
    watchlist: 'M12 3v18M3 12h18',
    settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9 2h6l1 4 4 1 2 5-3 3v5l-5 2-3-3H6l-4-5 2-4V5z',
    search: 'M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16m6-2 6 6',
    bell: 'M5 17h14l-2-4V8a5 5 0 0 0-10 0v5zM10 21h4',
    user: 'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10M3 22q0-9 9-9t9 9',
  };
  function icon(name) {
    var span = el('span', '', 'nav-icon');
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      (paths[name] || paths.movies) +
      '"/></svg>';
    return span;
  }
  function render(data, callbacks) {
    var root = document.getElementById('home-view');
    var active = root.contains(document.activeElement) ? document.activeElement : null,
      focusId = active && active.getAttribute('data-home-id'),
      focusIndex = active && Array.prototype.indexOf.call(root.querySelectorAll('button'), active),
      oldHero = active && root.querySelector('.home-hero'),
      previous = oldHero && oldHero.getAttribute('data-current'),
      importing = data.state === 'loading';
    root.textContent = '';
    var slides = [],
      selected = 0;
    for (var rank = 0; rank < Math.max(data.movies.length, data.series.length) && slides.length < 6; rank++) {
      [data.movies[rank], data.series[rank]].forEach(function (item) {
        if (item && item.artwork && slides.length < 6) slides.push(item);
      });
    }
    if (!slides.length && importing && data.channels.length) slides.push(data.channels[0]);
    if (previous) slides.forEach(function (slide, index) {
      if (slide.id === previous) selected = index;
    });
    var hero = el('section', '', 'home-hero'),
      art = el('div', '', 'hero-art'),
      copy = el('div', '', 'hero-copy'),
      dots = el('div', '', 'hero-dots');
    hero.setAttribute('aria-label', 'Destaques');
    copy.setAttribute('aria-live', 'polite');
    hero.appendChild(art);
    hero.appendChild(copy);
    function show(index) {
      selected = slides.length ? (index + slides.length) % slides.length : 0;
      var item = slides[selected];
      art.textContent = '';
      copy.textContent = '';
      dots.textContent = '';
      if (!item) {
        copy.appendChild(el('span', 'SEVEN TV', 'hero-tag'));
        copy.appendChild(el('h1', importing ? 'Sua biblioteca' : 'Seu próximo play começa aqui'));
        copy.appendChild(el('p', importing ? 'Os primeiros títulos vão aparecer aqui em instantes.' : 'Explore a sua biblioteca.'));
        if (importing) {
          var indicator = el('progress', '', 'first-library-progress');
          indicator.setAttribute('aria-label', 'Importação da biblioteca');
          copy.appendChild(indicator);
        }
        return;
      }
      hero.setAttribute('data-current', item.id);
      art.appendChild(image(item, null, true));
      copy.appendChild(
        el('span', item.kind === 'live' ? 'Canal em destaque' : item.kind === 'series' ? 'Série em destaque' : 'Filme em destaque', 'hero-tag')
      );
      var caption = callbacks.captionFor(item);
      copy.appendChild(el('h1', caption.title));
      var meta = [caption.year, caption.category];
      if (item.seasonCount)
        meta.push(item.seasonCount + (item.seasonCount === 1 ? ' temporada' : ' temporadas'));
      copy.appendChild(el('p', meta.filter(Boolean).join(' · ')));
      var actions = el('div', '', 'hero-actions'),
        watch = el('button', item.episodeCount ? 'Ver episódios' : 'Assistir agora', 'primary'),
        info = el('button', 'Mais informações', 'quiet');
      watch.type = info.type = 'button';
      watch.onclick = function () {
        callbacks.open(item, watch);
      };
      info.onclick = function () {
        details(item, callbacks, info);
      };
      actions.appendChild(watch);
      if (item.kind !== 'live') actions.appendChild(info);
      copy.appendChild(actions);
      slides.forEach(function (s, i) {
        var dot = el('button', '', 'hero-dot');
        dot.type = 'button';
        dot.setAttribute('aria-label', 'Destaque ' + (i + 1) + ' · ' + s.title);
        dot.setAttribute('aria-pressed', String(i === selected));
        dot.onclick = function () {
          show(i);
          dots.children[i].focus();
        };
        dots.appendChild(dot);
      });
    }
    hero.appendChild(dots);
    if (slides.length > 1) {
      ['Anterior', 'Próximo'].forEach(function (label, i) {
        var arrow = el('button', i ? '›' : '‹', 'hero-arrow ' + (i ? 'right' : 'left'));
        arrow.type = 'button';
        arrow.setAttribute('aria-label', label + ' destaque');
        arrow.onclick = function () {
          show(selected + (i ? 1 : -1));
        };
        hero.appendChild(arrow);
      });
    }
    show(selected);
    root.appendChild(hero);
    ['live', 'movies', 'series'].forEach(function (kind) {
      var button = document.querySelector('[data-nav="' + kind + '"]');
      var count = button.querySelector('small') || button.appendChild(el('small'));
      var total = data.counts && data.counts[kind];
      count.hidden = !Number.isFinite(total) || (importing && !total);
      count.textContent = count.hidden ? '' : total.toLocaleString('pt-BR');
    });
    if (importing && data.total > 0) {
      var note = el('p', 'Você já pode assistir. Mais títulos aparecerão automaticamente.', 'first-library-note');
      note.setAttribute('role', 'status');
      root.appendChild(note);
    }
    function row(title, items, view, mode) {
      if (!items.length) return;
      var section = el('section', '', 'home-section'),
        heading = el('div', '', 'home-section-heading');
      heading.appendChild(el('h2', title));
      if (view) {
        var all = el('button', 'Ver todos ›', 'text-button');
        all.type = 'button';
        all.onclick = function () {
          callbacks.navigate(view);
        };
        heading.appendChild(all);
      }
      section.appendChild(heading);
      var rail = el('div', '', 'home-rail ' + (mode || ''));
      items.forEach(function (item) {
        var button = el('button', '', 'home-card');
        button.type = 'button';
        button.setAttribute('data-home-id', item.id);
        button.appendChild(image(item));
        var caption = el('span', '', 'home-card-caption');
        caption.appendChild(
          el(
            'strong',
            mode === 'continue' && item.seriesTitle
              ? item.seriesTitle
              : item.kind === 'live'
                ? item.title
                : callbacks.captionFor(item).title
          )
        );
        if (mode === 'continue') {
          var progress = el('progress');
          progress.max = item.duration;
          progress.value = item.resumeAt;
          progress.setAttribute('aria-label', 'Progresso de ' + item.title);
          caption.appendChild(progress);
          caption.appendChild(
            el(
              'small',
              (item.episode ? 'T' + item.season + ' · Episódio ' + item.episode + ' · ' : '') +
                Math.floor(item.resumeAt / 60) +
                ' min assistidos'
            )
          );
        }
        button.appendChild(caption);
        button.onclick = function () {
          callbacks.open(item, button);
        };
        rail.appendChild(button);
      });
      section.appendChild(rail);
      root.appendChild(section);
    }
    row('Continuar assistindo', data.continueWatching || [], null, 'continue');
    row('Canais em destaque', data.channels, 'live', 'channels');
    row('Filmes em destaque', data.movies, 'movies');
    row('Séries em destaque', data.series, 'series');
    if (active) {
      var buttons = root.querySelectorAll('button'), target = buttons[focusIndex];
      if (focusId) Array.prototype.some.call(buttons, function (button) {
        if (button.getAttribute('data-home-id') !== focusId) return false;
        target = button;
        return true;
      });
      (target || document.querySelector('[data-nav="home"]')).focus();
    }
  }
  var dismissDetails = function () {
      return false;
    },
    restoringDetailsFocus = false,
    activeInlineSource = null;
  // Prefer the first regular season. A missing season 1 falls back only to an available season.
  function firstSeriesEpisode(item, signal) {
    function read(season) {
      var params = new URLSearchParams({ season: String(season) });
      return fetch('/api/provider/items/' + encodeURIComponent(item.id) + '/episodes?' + params.toString(), {
        credentials: 'same-origin',
        signal: signal,
      }).then(function (r) {
        if (!r.ok) throw Error('episodes');
        return r.json();
      });
    }
    function first(data) {
      var ep = Array.isArray(data.items) && data.items[0];
      if (ep && ep.kind === 'series' && ep.seriesTitle === item.seriesTitle && /^[a-f0-9-]{36}$/.test(ep.id))
        return ep;
      return null;
    }
    return read(1).then(function (data) {
      var ep = first(data);
      if (ep) return ep;
      var seasons = Array.isArray(data.seasons)
        ? data.seasons
            .map(function (s) {
              return s.season;
            })
            .filter(function (s) {
              return s === null || (Number.isInteger(s) && s >= 0 && s !== 1);
            })
        : [];
      var regular = seasons
        .filter(function (s) {
          return s > 0;
        })
        .sort(function (a, b) {
          return a - b;
        });
      var fallback = regular.length
        ? regular[0]
        : seasons.indexOf(0) !== -1
          ? 0
          : seasons.indexOf(null) !== -1
            ? 'unknown'
            : null;
      if (fallback === null) return null;
      return read(fallback).then(first);
    });
  }
  var activePrimary = null;
  function details(item, callbacks, previous, focusPrimary) {
    var dialog = document.getElementById('details-panel'),
      inline = !!callbacks.inline,
      layout = document.querySelector('.catalog-layout'),
      shell = document.querySelector('.tv-shell'),
      grouped = !!(item.episodeCount && item.seriesTitle);
    if (inline && previous && activeInlineSource === previous && !dialog.hidden) {
      if (focusPrimary && activePrimary) activePrimary.focus();
      return;
    }
    dismissDetails(false);
    activeInlineSource = inline ? previous : null;
    dialog.textContent = '';
    dialog.classList.toggle('details-inline', inline);
    if (inline) {
      layout.appendChild(dialog);
      layout.classList.add('with-details');
      dialog.setAttribute('role', 'region');
      dialog.removeAttribute('aria-modal');
      dialog.removeAttribute('data-focus-scope');
      if (previous) {
        previous.setAttribute('aria-pressed', 'true');
      }
    } else {
      shell.appendChild(dialog);
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('data-focus-scope', '');
    }
    var art = image(item, null, true);
    dialog.appendChild(art);
    var text = el('div', '', 'details-copy');
    var caption = inline && callbacks.caption;
    text.appendChild(el('h2', caption ? caption.title : item.title));
    if (!caption) text.appendChild(el('p', item.category || ''));
    if (grouped && !inline) text.appendChild(el('p', item.episodeCount + ' episódios na biblioteca'));
    var summary = el('p', '', 'details-summary');
    if (inline) {
      summary.textContent = caption ? [caption.year, caption.category].filter(Boolean).join(' · ') : '';
      text.appendChild(summary);
    }
    var metadata = el('div', '', 'title-metadata');
    metadata.setAttribute('aria-live', 'polite');
    var cancelled = false,
      controller = new AbortController(),
      episodeController = null;
    function hide(restore) {
      cancelled = true;
      activeInlineSource = null;
      activePrimary = null;
      controller.abort();
      if (episodeController) episodeController.abort();
      dialog.hidden = true;
      layout.classList.remove('with-details');
      dialog.classList.remove('details-inline');
      shell.appendChild(dialog);
      if (previous) {
        previous.setAttribute('aria-pressed', 'false');
        if (restore && document.contains(previous)) {
          restoringDetailsFocus = true;
          try {
            previous.focus();
          } finally {
            restoringDetailsFocus = false;
          }
        }
      }
    }
    var canPlaySeries = grouped && typeof callbacks.playEpisode === 'function';
    var actions = el('div', '', 'details-actions'),
      watch = el(
        'button',
        canPlaySeries ? 'Reproduzir' : grouped ? 'Ver episódios' : 'Assistir agora',
        'primary'
      ),
      close = el('button', inline ? '×' : 'Fechar informações', 'quiet details-close');
    watch.type = close.type = 'button';
    close.setAttribute('aria-label', 'Fechar informações');
    close.onclick = function () {
      if (inline && callbacks.collapse) callbacks.collapse();
      hide(true);
    };
    dismissDetails = function (restore) {
      if (dialog.hidden) return false;
      hide(restore !== false);
      return true;
    };
    var openingFirst = false;
    activePrimary = inline ? watch : null;
    watch.onclick = function () {
      if (canPlaySeries) {
        if (openingFirst) return;
        openingFirst = true;
        watch.setAttribute('aria-busy', 'true');
        feedback.textContent = '';
        firstSeriesEpisode(item, controller.signal)
          .then(function (ep) {
            if (cancelled) return;
            if (!ep) {
              feedback.textContent = 'Nenhum episódio disponível.';
              return;
            }
            hide(false);
            callbacks.playEpisode(ep, previous, true);
          })
          .catch(function () {
            if (!cancelled) feedback.textContent = 'Não foi possível iniciar a série. Tente novamente.';
          })
          .then(function () {
            if (!cancelled) {
              openingFirst = false;
              watch.removeAttribute('aria-busy');
            }
          });
        return;
      }
      hide(false);
      callbacks.open(item, previous);
    };
    actions.appendChild(watch);
    var saves = {};
    if (item.kind !== 'live') {
      [
        ['watchlist', '＋ Minha Lista', '✓ Na Minha Lista'],
        ['favorites', '♡', '♥'],
      ].forEach(function (entry) {
        var b = el('button', entry[1], 'quiet');
        b.type = 'button';
        b.disabled = true;
        b.setAttribute('aria-label', entry[0] === 'favorites' ? 'Favoritar título' : 'Minha Lista');
        b.setAttribute('aria-pressed', 'false');
        function paint(value) {
          if (!inline) {
            b.textContent = value ? entry[2] : entry[1];
            return;
          }
          b.title =
            entry[0] === 'favorites'
              ? value
                ? 'Remover dos favoritos'
                : 'Favoritar título'
              : value
                ? 'Remover da Minha Lista'
                : 'Adicionar à Minha Lista';
          b.textContent = '';
          b.appendChild(icon(value && entry[0] === 'watchlist' ? 'check' : entry[0]));
        }
        paint(false);
        saves[entry[0]] = {
          button: b,
          set: function (value) {
            b.setAttribute('aria-pressed', String(value));
            paint(value);
          },
        };
        b.onclick = function () {
          var enabled = b.getAttribute('aria-pressed') !== 'true';
          b.disabled = true;
          fetch('/api/provider/items/' + encodeURIComponent(item.id) + '/save', {
            method: 'POST',
            mode: 'same-origin',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-Seven-TV-Login': '1' },
            body: JSON.stringify({ collection: entry[0], enabled: enabled }),
          })
            .then(function (r) {
              if (!r.ok) throw Error('save');
              if (!cancelled) {
                saves[entry[0]].set(enabled);
                item[entry[0] === 'favorites' ? 'favorite' : 'listed'] = enabled;
                feedback.textContent = '';
                if (callbacks.saved) callbacks.saved(entry[0], enabled);
              }
            })
            .catch(function () {
              if (!cancelled) feedback.textContent = 'Não foi possível salvar. Tente novamente.';
            })
            .then(function () {
              if (!cancelled) b.disabled = false;
            });
        };
        actions.appendChild(b);
      });
    }
    var feedback = el('p', '', 'details-feedback');
    feedback.setAttribute('role', 'status');
    text.appendChild(actions);
    text.appendChild(feedback);
    text.appendChild(metadata);
    if (!inline) text.appendChild(close);
    else dialog.appendChild(close);
    var episodeSection = el('section', '', 'details-episodes');
    if (canPlaySeries) {
      episodeSection.appendChild(el('h3', 'Episódios'));
      var tabs = el('div', '', 'episode-tabs'),
        list = el('div', '', 'episode-list'),
        more = el('button', 'Mais episódios', 'quiet');
      more.type = 'button';
      more.hidden = true;
      tabs.setAttribute('role', 'group');
      tabs.setAttribute('aria-label', 'Temporadas');
      episodeSection.appendChild(tabs);
      episodeSection.appendChild(list);
      episodeSection.appendChild(more);
      text.appendChild(episodeSection);
      var season = '',
        next = null;
      function loadEpisodes(append) {
        if (episodeController) episodeController.abort();
        var request = new AbortController();
        episodeController = request;
        var focusMore = document.activeElement === more;
        more.disabled = true;
        if (!append) list.textContent = '';
        var params = new URLSearchParams({ season: season, cursor: append ? next || '' : '' });
        fetch('/api/provider/items/' + encodeURIComponent(item.id) + '/episodes?' + params.toString(), {
          credentials: 'same-origin',
          signal: request.signal,
        })
          .then(function (r) {
            if (!r.ok) throw Error('episodes');
            return r.json();
          })
          .then(function (data) {
            if (cancelled || request !== episodeController) return;
            if (!season && data.seasons.length) {
              var preferred =
                data.seasons.find(function (entry) {
                  return entry.season > 0;
                }) || data.seasons[0];
              season = preferred.season === null ? 'unknown' : String(preferred.season);
              if (data.seasons.length > 1) {
                loadEpisodes(false);
                return;
              }
            }
            if (!tabs.childNodes.length)
              data.seasons.forEach(function (s) {
                var value = s.season === null ? 'unknown' : String(s.season),
                  b = el('button', s.season === null ? 'Sem temporada' : 'Temporada ' + s.season, 'quiet');
                b.type = 'button';
                b.setAttribute('data-season', value);
                b.onclick = function () {
                  if (season === value) return;
                  season = value;
                  next = null;
                  Array.prototype.forEach.call(tabs.querySelectorAll('button'), function (tab) {
                    tab.setAttribute('aria-pressed', String(tab.getAttribute('data-season') === season));
                  });
                  loadEpisodes(false);
                };
                tabs.appendChild(b);
              });
            Array.prototype.forEach.call(tabs.querySelectorAll('button'), function (tab) {
              tab.setAttribute('aria-pressed', String(tab.getAttribute('data-season') === season));
            });
            var firstAdded = null;
            data.items.forEach(function (ep) {
              var b = el('button', '', 'episode-row');
              b.type = 'button';
              b.appendChild(image(ep));
              var label = el('span', '', 'episode-label');
              label.appendChild(el('strong', ep.episode ? 'Episódio ' + ep.episode : ep.title));
              if (ep.episode) label.appendChild(el('small', ep.title));
              b.appendChild(label);
              b.appendChild(el('span', '', 'episode-play'));
              b.onclick = function () {
                hide(false);
                callbacks.playEpisode(ep, previous);
              };
              if (!firstAdded) firstAdded = b;
              list.appendChild(b);
            });
            if (!append && !data.items.length) list.appendChild(el('p', 'Nenhum episódio disponível.'));
            next = data.next;
            more.textContent = 'Mais episódios';
            more.hidden = !next;
            more.disabled = false;
            if (
              focusMore &&
              firstAdded &&
              (document.activeElement === document.body || document.activeElement === more)
            )
              firstAdded.focus();
          })
          .catch(function () {
            if (!cancelled && request === episodeController) {
              if (!append) list.textContent = 'Não foi possível consultar os episódios.';
              more.textContent = 'Tentar novamente';
              more.hidden = false;
              more.disabled = false;
            }
          });
      }
      more.onclick = function () {
        loadEpisodes(!!next);
      };
      loadEpisodes(false);
    }
    dialog.appendChild(text);
    dialog.hidden = false;
    dialog.scrollTop = 0;
    if (!inline || focusPrimary) watch.focus();
    fetch('/api/provider/items/' + encodeURIComponent(item.id) + '/info', {
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then(function (r) {
        if (!r.ok) throw Error('metadata');
        return r.json();
      })
      .then(function (data) {
        if (cancelled) return;
        metadata.textContent = '';
        if (saves.favorites) {
          saves.favorites.set(!!data.favorite);
          saves.watchlist.set(!!data.listed);
          saves.favorites.button.disabled = false;
          saves.watchlist.button.disabled = false;
        }
        if (!data.available) {
          if (!inline)
            metadata.appendChild(el('p', 'Este título ainda não tem informações adicionais no servidor.'));
          return;
        }
        var badges = [];
        if (data.year || (caption && caption.year)) badges.push(data.year || caption.year);
        if (caption && (data.genre || caption.category)) badges.push(data.genre || caption.category);
        if (grouped && item.seasonCount)
          badges.push(item.seasonCount + ' temporada' + (item.seasonCount === 1 ? '' : 's'));
        else if (data.durationMinutes)
          badges.push(data.durationMinutes + ' min' + (grouped ? ' por episódio' : ''));
        if (data.rating) badges.push('★ ' + data.rating + '/10');
        if (data.age) badges.push(data.age);
        if (inline) {
          summary.textContent = badges.join(' · ');
        } else if (badges.length) metadata.appendChild(el('p', badges.join(' · '), 'metadata-badges'));
        if (data.synopsis) metadata.appendChild(el('p', data.synopsis, 'metadata-synopsis'));
        var credits = metadata;
        if (inline) {
          credits = el('div', '', 'credits');
          credits.hidden = true;
        }
        [
          ['Gênero', inline ? null : data.genre],
          ['Elenco', data.cast],
          ['Direção', data.director],
          ['País', data.country],
        ].forEach(function (entry) {
          if (!entry[1]) return;
          var line = el('p', '');
          line.appendChild(el('strong', entry[0] + ': '));
          line.appendChild(document.createTextNode(entry[1]));
          credits.appendChild(line);
        });
        if (inline && (credits.childNodes.length || (data.synopsis && data.synopsis.length > 120))) {
          metadata.classList.add('summary-short');
          var expand = el('button', 'Mais informações', 'credits-toggle');
          expand.type = 'button';
          expand.setAttribute('aria-expanded', 'false');
          expand.onclick = function () {
            credits.hidden = !credits.hidden;
            metadata.classList.toggle('summary-short', credits.hidden);
            expand.textContent = credits.hidden ? 'Mais informações' : 'Menos informações';
            expand.setAttribute('aria-expanded', String(!credits.hidden));
            if (credits.hidden || !credits.childNodes.length) expand.scrollIntoView({ block: 'nearest' });
            else credits.scrollIntoView({ block: 'nearest' });
          };
          metadata.appendChild(expand);
          metadata.appendChild(credits);
        }
      })
      .catch(function () {
        if (!cancelled) {
          metadata.textContent = 'Não foi possível carregar as informações. Tente novamente.';
          if (saves.favorites && typeof item.favorite === 'boolean') {
            saves.favorites.set(item.favorite);
            saves.watchlist.set(!!item.listed);
            saves.favorites.button.disabled = false;
            saves.watchlist.button.disabled = false;
          }
        }
      });
  }
  window.SevenTVUI = {
    image: image,
    icon: icon,
    renderHome: render,
    showDetails: details,
    isRestoringDetailsFocus: function () {
      return restoringDetailsFocus;
    },
    dismissDetails: function (restore) {
      return dismissDetails(restore);
    },
  };
})();
