// Mistakes that would only show up after publishing.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('..', import.meta.url), read = (name) => readFileSync(new URL(name, root), 'utf8');
const listed = [...read('sw.js').match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const scripts = readdirSync(new URL('js', root), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`);

test('every file the site needs is on the offline list, and exists', () => {
  const icons = readdirSync(new URL('icons', root)).map((f) => `icons/${f}`);
  assert.deepEqual([...listed].sort(), ['./', 'style.css', 'manifest.webmanifest', ...icons, ...scripts].sort());
});

test('no path starts at the top of the domain, because the site is in a subfolder', () => {
  for (const name of ['index.html', 'manifest.webmanifest', 'style.css', 'sw.js', ...scripts]) {
    assert.doesNotMatch(read(name), /(?:src|href|url|from|import|register|Worker)\s*[=(:]?\s*\(?["']\/(?!\/)/, name);
  }
});
