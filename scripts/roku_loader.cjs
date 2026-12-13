// Optional artwork regeneration. Use the same Playwright installation as tests/browser.
// The Roku package includes the rendered atlas and never needs Chromium on the device.
'use strict';
const { chromium } = require('playwright-core');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

async function render() {
  const browser = await chromium.launch({ executablePath: process.env.TV_CHROMIUM || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 768, height: 576 } });
    await page.route('**/*', route => {
      const name = new URL(route.request().url()).pathname.slice(1);
      if (['video-loader.css', 'seven-logo.svg', 'water.svg'].includes(name))
        return route.fulfill({ path: path.join(root, 'apps/web', name) });
      if (name) return route.abort();
      return route.fulfill({ contentType: 'text/html', body:
        '<!doctype html><link rel="stylesheet" href="video-loader.css">' +
        '<style>body{margin:0;display:grid;grid-template-columns:repeat(8,96px)}' +
        '.video-loader{position:relative;top:0;left:0;transform:none;width:96px;height:96px}</style>' +
        '<div class="video-loader"></div>'.repeat(48) });
    });
    await page.goto('https://tv.test/');
    await page.evaluate(async () => {
      const frames = document.querySelectorAll('.video-loader');
      for (const [i, node] of frames.entries()) {
        const [animation] = node.getAnimations({ subtree: true });
        animation.pause();
        animation.currentTime = i * animation.effect.getTiming().duration / frames.length;
        await animation.ready;
      }
    });
    await page.screenshot({ path: path.join(root, 'platforms/roku/loader.png'), omitBackground: true });
  } finally {
    await browser.close();
  }
}
render().catch(error => { console.error(error); process.exitCode = 1; });
