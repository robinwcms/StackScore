// The service worker in a small stand-in for a browser: does a visitor get the new version, and never a mix?
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const SITE = 'https://example.github.io/StackScore/', code = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const wait = (ms = 0) => new Promise((done) => setTimeout(done, ms));

/** One visitor's browser. `site.version` is what is published, and `site.missing` is a file that isn't there yet. */
function browser(site) {
  const stores = new Map(), listeners = {}, pages = [], full = (request) => new URL(request.url ?? request, SITE).href;
  const cache = (files) => ({
    put: async (request, response) => { files.set(full(request), response); },
    match: async (request) => files.get(full(request).split('?')[0])?.clone(),
  });
  const caches = {
    keys: async () => [...stores.keys()],
    open: async (name) => { if (!stores.has(name)) stores.set(name, new Map()); return cache(stores.get(name)); },
    delete: async (name) => stores.delete(name),
  };
  const fetch = async (request) => {
    await wait(2);
    if (site.offline) throw new TypeError('no connection');
    if (site.missing && full(request).endsWith(site.missing)) return new Response('', { status: 404 });
    return new Response(`${site.version} ${full(request)}`, { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'max-age=600' } });
  };
  const registration = { installing: null, waiting: null }, self = { skipWaiting() {}, addEventListener: (type, listener) => { listeners[type] = listener; } };
  const clients = { claim: async () => {}, matchAll: async () => pages };
  vm.runInNewContext(code, { self, caches, clients, registration, fetch, location: new URL(SITE), URL, Response, Date, Promise });

  /** Sends the worker an event. Gives its answer, and waits for its background work unless told not to. */
  const send = async (type, details = {}, background = true) => {
    const work = [];
    let answer;
    listeners[type]({ ...details, waitUntil: (promise) => work.push(promise), respondWith: (promise) => { answer = promise; } });
    const response = await answer;
    const done = Promise.all(work);
    if (background) await done;
    return response && { done, version: (await response.text()).split(' ')[0], keep: response.headers.get('Cache-Control') };
  };
  const ask = (file, mode, background) => send('fetch', { request: { method: 'GET', mode, url: SITE + file } }, background);
  return {
    stores, pages, registration,
    install: async () => { await send('install'); await send('activate'); },
    /** Opens the site in a page that notes what the worker tells it. */
    open: async (background) => {
      const page = { url: `${SITE}#score`, told: 0, opened: [], postMessage() { this.told++; }, navigate(url) { this.opened.push(url); return Promise.resolve(); } };
      pages.splice(0, 1, page);
      return { ...await ask('', 'navigate', background), page };
    },
    file: (name = 'js/main.js') => ask(name, 'cors'),
    comeBack: () => send('message'),
  };
}
const visited = async (site) => { const b = browser(site); await b.install(); await wait(2); return b; };

test('a new version reaches a page that is open, and nothing is mixed on the way', async () => {
  const site = { version: 'one' }, b = await visited(site);
  site.version = 'two';
  const first = await b.open();
  assert.equal(first.version, 'one', 'opens at once with the saved copy');
  assert.equal(first.page.told, 1);
  assert.equal((await b.file()).version, 'one', 'the page keeps getting files from its own copy');
  const second = await b.open();
  assert.equal(second.version, 'two');
  assert.equal(second.page.told, 0, 'told once, or it would load again forever');
  assert.equal((await b.file()).version, 'two');
  assert.equal(b.stores.size, 1);
  assert.equal((await b.file()).keep, 'no-cache', 'or the browser would reuse files of the version before');
});

test('someone who comes back to an open page hears about a new version', async () => {
  const site = { version: 'one' }, b = await visited(site), { page } = await b.open();
  await b.comeBack();
  assert.equal(page.told, 0);
  site.version = 'two';
  await b.comeBack();
  assert.equal(page.told, 1);
});

test('a half-published version is never used, and nothing is left of it', async () => {
  const site = { version: 'one' }, b = await visited(site);
  Object.assign(site, { version: 'two', missing: 'js/core/match.js' });
  assert.equal((await b.open()).page.told, 0);
  assert.equal((await b.open()).version, 'one');
  assert.equal(b.stores.size, 1);
});

test('it opens without a connection, or while the connection is slow', async () => {
  const site = { version: 'one' }, b = await visited(site);
  site.offline = true;
  assert.equal((await b.open()).version, 'one');
  assert.equal((await b.file()).version, 'one');
  site.offline = false;
  const { version, done } = await b.open(false);
  assert.equal(version, 'one');
  await done;
});

test("what a cut-off download left behind is removed, and other projects' storage isn't", async () => {
  const site = { version: 'one' }, b = await visited(site);
  b.stores.set('stackscore-site-9999999999999', new Map()).set('another-project', new Map());
  await b.open();
  assert.deepEqual([...b.stores.keys()].filter((name) => !/^stackscore-site-1/.test(name)), ['another-project']);
  assert.equal(b.stores.size, 2);
});

test('it leaves the copy to a new service worker, which may need more files', async () => {
  const site = { version: 'one' }, b = await visited(site);
  site.version = 'two';
  b.registration.installing = {};
  await b.open();
  assert.equal(b.stores.size, 1);
});

test('pages from before live scoring are opened again, once. Newer ones may be scoring, so they are left alone', async () => {
  for (const [files, opened] of [[[], [SITE]], [[[`${SITE}js/live.js`, new Response('')]], []]]) {
    const b = browser({ version: 'two' }), { page } = await b.open();
    b.stores.set('stackscore-copy-1798000000000', new Map(files));
    await b.install();
    assert.deepEqual(page.opened, opened, 'without the # part, or it would not load again');
    assert.ok(![...b.stores.keys()].some((name) => name.startsWith('stackscore-copy-')));
    await b.install();
    assert.deepEqual(page.opened, opened);
  }
});
