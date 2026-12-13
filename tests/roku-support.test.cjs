'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'apps', 'roku-support');
const pages = ['index.html', 'privacidade.html', 'termos.html'];
for (const filename of pages) {
  test('Seven TV Roku • ' + filename, () => {
    const html = fs.readFileSync(path.join(root, filename), 'utf8');
    assert.match(html, /<html lang="pt-BR">/);
    assert.match(html, /<h1(?:\s+[^>]*)?>[^<]+<\/h1>/);
    assert.match(html, /Seven star tecnology/);
    assert.match(html, /href="mailto:/);
    assert.match(html, /href="tel:\+55/);
    assert.doesNotMatch(html, /<script\b|<form\b|rascunho|SIGMA_API_TOKEN|\bTODO\b/i);
    for (const name of pages) assert.ok(html.includes('href="' + name + '"'), name);
    for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(?:mailto:|tel:|https:\/\/)/.test(url)) continue;
      assert.equal(path.basename(url), url);
      assert.ok(fs.statSync(path.join(root, url)).isFile(), url);
    }
  });
}
