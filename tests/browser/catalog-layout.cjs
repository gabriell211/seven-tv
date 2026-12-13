'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const web = path.join(__dirname, '../../apps/web');
const groups = [
  'Filmes | 🌟 Ação',
  '✨ Animação',
  '✨ Aventura',
  '✨ CINEMA EXCLUSIVO SUPER',
  'Comédia',
  'Crime',
  'Documentários',
  'Drama',
  'Família',
  'Fantasia',
  'Faroeste',
  'Ficção',
  'Guerra',
  'Lançamentos',
  'Legendados',
  'Mistério',
  'Nacionais',
  'Romance',
  'Suspense',
  'Terror',
];
function titles(kind) {
  const names = [
    'A Lenda de Lantern’s Lane',
    'A Justiceira',
    'A Ladra Solitária',
    'A Lagoa Azul',
    'Além do Mar',
    'A Lei das Ruas',
    'A Lenda',
    'Aventura de Verão',
  ];
  return Array.from({ length: 37 }, (_, i) => {
    const id = 'aaaaaaaa-aaaa-4aaa-aaaa-' + String(i + 1).padStart(12, '0');
    const title = names[i % names.length] + ' (2021)';
    return {
      id,
      kind,
      title,
      category: groups[i % groups.length],
      artwork: '/api/provider/items/' + id + '/art',
      ...(kind === 'series' ? { seriesTitle: title, episodeCount: 32, seasonCount: 2 } : {}),
    };
  });
}
const movies = titles('movies'),
  series = titles('series');
const categoryCounts = {
  total: 17104,
  groups: groups.map((category, i) => ({ category, count: i === 0 ? 10249 : 345 - i })),
};
test('TV catalog keeps counts, posters, filters and details readable with a full library', async (t) => {
  const browser = await chromium.launch({
    executablePath: process.env.TV_CHROMIUM || undefined,
    args: ['--disable-gpu'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ userAgent: 'webOS Smart-TV', viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(4500);
  const channels = titles('live').map((item, i) => ({
    ...item,
    category: 'Canais | ✨ Esportes',
    title: 'Canal de Esportes ' + (i + 1) + ' HD',
  }));
  const queries = [],
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === '/hls.min.js') return route.fulfill({ body: '', contentType: 'text/javascript' });
    if (/^\/[a-z0-9.-]+\.(css|svg|html|js)$/.test(pathname))
      return route.fulfill({ path: path.join(web, path.basename(pathname)) });
    if (pathname.endsWith('/home'))
      return route.fulfill({
        json: {
          state: 'ready',
          movies: movies.slice(0, 10),
          series: series.slice(0, 10),
          channels: channels.slice(0, 10),
          counts: { live: 1278, series: 13487, movies: 21549 },
        },
      });
    if (pathname.endsWith('/catalog')) {
      queries.push(Object.fromEntries(searchParams));
      if (searchParams.get('kind') === 'live')
        return route.fulfill({
          json: {
            state: 'ready',
            items: channels,
            groups: ['Canais | ✨ Esportes', ...groups.slice(1)],
            next: null,
          },
        });
      return route.fulfill({
        json: {
          state: 'ready',
          items: searchParams.get('kind') === 'series' ? series : movies,
          groups,
          categoryCounts,
          next: null,
        },
      });
    }
    if (pathname.endsWith('/info'))
      return route.fulfill({
        json: {
          available: true,
          year: 2021,
          genre: 'Terror',
          rating: 5.8,
          durationMinutes: 95,
          synopsis:
            'Uma jovem e seus amigos viajam para uma cidade do interior. Ao se perderem na estrada, encontram uma velha casa abandonada e começam a investigar a lenda local.',
          cast: 'Rita de Cássia, Pedro Alves, Enzo Almeida',
          director: 'Júlia Neves',
          country: 'Brasil',
        },
      });
    if (pathname.endsWith('/episodes'))
      return route.fulfill({
        json: {
          items: [{ ...series[0], title: 'O começo', season: 1, episode: 1 }],
          seasons: [
            { season: 1, count: 16 },
            { season: 2, count: 16 },
          ],
        },
      });
    if (pathname.endsWith('/art')) {
      const hue = (Number(pathname.split('/')[4].slice(-2)) * 49) % 360;
      return route.fulfill({
        contentType: 'image/svg+xml',
        body:
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><defs><linearGradient id="g" x2=".5" y2="1"><stop stop-color="hsl(' +
          hue +
          ',65%,70%)"/><stop offset="1" stop-color="#131125"/></linearGradient></defs><rect width="200" height="300" fill="url(#g)"/><circle cx="105" cy="120" r="39" fill="white" opacity=".6"/><path d="M0 160L80 90L200 235V300H0Z" fill="#131125" opacity=".6"/></svg>',
      });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  const snap = async (name) => {
    if (process.env.TV_SNAPSHOTS)
      await page.screenshot({ path: path.join(process.env.TV_SNAPSHOTS, 'catalog-' + name + '.png') });
  };
  await page.goto('https://tv.test/tv.html');
  await page.waitForSelector('.hero-actions');
  await snap('home');
  assert.equal(await page.isVisible('#header-home'), false);
  assert.equal(await page.isVisible('.primary-menu'), true);
  await page.click('[data-nav=movies]');
  assert.equal(await page.isVisible('.primary-menu'), false);
  await page.waitForSelector('.details-inline .credits-toggle');
  await page.mouse.move(0, 0);
  for (const [width, height, columns] of [
    [1280, 720, 4],
    [1920, 1080, 5],
    [1366, 768, 4],
    [1024, 768, 3],
    [390, 844, 2],
  ]) {
    await page.setViewportSize({ width, height });
    await snap(width);
    const layout = await page.evaluate(() => {
      const cats = document.querySelector('#category-list'),
        cards = Array.from(document.querySelectorAll('#results .poster-card'));
      const within = (child, parent) =>
        child.getBoundingClientRect().right <= parent.getBoundingClientRect().right + 1;
      return {
        horizontal: document.documentElement.scrollWidth > innerWidth,
        vertical: innerWidth > 800 && document.documentElement.scrollHeight > innerHeight,
        clipped:
          cats.scrollWidth > cats.clientWidth ||
          Array.from(cats.querySelectorAll('.category-count')).some((c) => !within(c, cats)),
        columns: cards.filter((card) => card.offsetTop === cards[0].offsetTop).length,
        overflow: cards.some((card) => !within(card, document.querySelector('.catalog-feed'))),
      };
    });
    assert.deepEqual(
      layout,
      { horizontal: false, vertical: false, clipped: false, columns, overflow: false },
      String(width)
    );
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  assert.equal(await page.textContent('.poster-card:first-child .card-caption small'), '2021 · Ação');
  assert.equal(await page.textContent('.details-inline h2'), 'A Lenda de Lantern’s Lane');
  await page.click('.credits-toggle');
  assert.equal(await page.isVisible('.credits'), true);
  await page.click('#category-list button:nth-child(2)');
  await page.waitForSelector('.credits-toggle');
  assert.equal(queries.at(-1).category, groups[0]);
  const activeIndex = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll('#results .poster-card')).indexOf(document.activeElement)
    );
  const key = (name) => page.keyboard.press(name);
  await key('ArrowRight');
  assert.equal(await activeIndex(), 0);
  for (let i = 0; i < 4; i++) await key('ArrowDown');
  assert.equal(await activeIndex(), 16);
  assert.equal(await page.evaluate(() => document.querySelector('.catalog-feed').scrollTop > 0), true);
  await key('ArrowRight');
  assert.equal(await activeIndex(), 17);
  assert.equal(await page.textContent('.details-inline h2'), 'A Justiceira');
  await key('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Assistir agora');
  await key('Escape');
  assert.equal(await activeIndex(), 17);
  await key('ArrowLeft');
  await key('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-category')), groups[0]);
  await key('ArrowRight');
  assert.equal(await activeIndex(), 16);
  await page.click('#vod-list');
  await page.locator('#results .poster-card').nth(16).focus();
  await key('ArrowDown');
  assert.equal(await activeIndex(), 18);
  await snap('list');
  await page.click('#vod-grid');
  await page.click('.details-inline .details-close');
  await key('ArrowDown');
  assert.equal(await activeIndex(), 24);
  assert.equal(await page.isVisible('.details-inline'), false);
  await key('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Assistir agora');
  await key('Escape');
  assert.equal(await activeIndex(), 24);
  assert.equal(await page.isVisible('.details-inline'), true);
  await key('Escape');
  assert.equal(await page.getAttribute('body', 'data-view'), 'home');
  await page.click('[data-nav=series]');
  await page.waitForSelector('.details-inline .episode-row');
  await page.mouse.move(0, 0);
  await snap('series');
  await page.waitForSelector('.details-inline .credits-toggle');
  await page.focus('.details-inline .primary');
  await key('ArrowDown');
  await key('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-season')), '1');
  await key('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains('episode-row')), true);
  await page.click('#header-home');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-nav')), 'series');
  await page.click('[data-nav=live]');
  await page.waitForSelector('.channel-entry');
  assert.equal(await page.isVisible('.primary-menu'), false);
  assert.equal(await page.textContent('#category-list button:nth-child(2)'), 'Esportes');
  await snap('channels');
  const channelIndex = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll('.channel-card')).indexOf(document.activeElement)
    );
  assert.equal(await channelIndex(), 0);
  for (let i = 0; i < 10; i++) await key('ArrowDown');
  assert.equal(await channelIndex(), 10);
  assert.equal(await page.isVisible('#player-panel'), false);
  await key('ArrowLeft');
  await key('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'header-home');
  await key('ArrowDown');
  await key('ArrowRight');
  assert.equal(await channelIndex(), 0);
  await page.click('#live-grid');
  await page.locator('.channel-card').first().focus();
  await key('ArrowDown');
  assert.equal(await channelIndex(), 2);
  await key('ArrowRight');
  assert.equal(
    await page.evaluate(() => document.activeElement.classList.contains('channel-favorite')),
    true
  );
  await key('ArrowRight');
  assert.equal(await channelIndex(), 3);
  for (const [width, height] of [
    [1920, 1080],
    [1366, 768],
    [1280, 720],
    [960, 540],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await snap('channels-' + width);
    assert.equal(
      await page.evaluate(() => {
        const panel = document.querySelector('.preview-placeholder');
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          panel.scrollHeight <= panel.clientHeight + 1 &&
          document.querySelector('.catalog-feed').scrollWidth <=
            document.querySelector('.catalog-feed').clientWidth + 1
        );
      }),
      true,
      String(width)
    );
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const section of ['sports', 'kids', 'favorites', 'watchlist', 'settings']) {
    await page.click('#header-home');
    await page.click('[data-nav=' + section + ']');
    assert.equal(await page.isVisible('.primary-menu'), false);
    assert.equal(await page.isVisible('.sidebar'), section === 'sports' || section === 'kids');
    assert.equal(await page.isVisible('#header-home'), true);
  }
  assert.deepEqual(errors, []);
});
