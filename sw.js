// Lets the site open without a connection, and brings new versions to the pages that are open.
//
// A page opens at once from the copy saved on the device, while a fresh copy is fetched. A copy is only
// used once every file in it has arrived, and a page keeps using the copy it opened with, so old and new
// files never mix. If the fresh copy is different, the open pages hear about it (see js/update.js).
// There is no version number to update: just publish the files.
const FILES = [
  './', 'style.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'js/main.js', 'js/model.js', 'js/storage.js', 'js/update.js', 'js/live.js', 'js/live-worker.js', 'js/vendor/preact-htm.js',
  'js/views/common.js', 'js/views/field.js', 'js/views/live.js', 'js/views/score.js', 'js/views/start.js',
  'js/core/analyzer.js', 'js/core/behind.js', 'js/core/camera.js', 'js/core/colors.js', 'js/core/decoder.js', 'js/core/field.js',
  'js/core/finder.js', 'js/core/halves.js', 'js/core/livelook.js', 'js/core/match.js', 'js/core/place.js', 'js/core/robotnet.js', 'js/core/robots.js',
  'js/core/scoring.js', 'js/core/spots.js', 'js/core/stack.js', 'js/core/strip.js', 'js/core/toggles.js',
];
// Other GitHub Pages sites of the same account share this storage, so only touch our own.
const PREFIX = 'stackscore-site-', COMPLETE = 'complete';
// What the first versions of this file used. Their pages don't listen for new versions.
const FIRST_PREFIX = 'stackscore-copy-';

const ourCaches = async (prefix) => (await caches.keys()).filter((name) => name.startsWith(prefix)).sort();

/** Oldest first. The next page to open gets the newest complete copy, and the pages that are open use the oldest. */
async function copies({ complete }) {
  const found = [];
  for (const name of await ourCaches(PREFIX)) {
    const copy = await caches.open(name);
    if (!!await copy.match(COMPLETE) === complete) found.push({ name, copy });
  }
  return found;
}

async function isSame(one, other) {
  for (const file of FILES) if (await (await one.match(file))?.text() !== await (await other.match(file)).text()) return false;
  return true;
}

/** Fetches every file again, and keeps them if anything changed. */
async function fetchCopy() {
  for (const { name } of await copies({ complete: false })) await caches.delete(name); // left by a try that was cut off
  const name = PREFIX + Date.now(), copy = await caches.open(name);
  try {
    await Promise.all(FILES.map(async (file) => {
      // Asks the server whether the file changed, and only downloads it if it did.
      const response = await fetch(file, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      // Without this header the browser would reuse files it remembers from an older copy.
      const headers = { 'Content-Type': response.headers.get('Content-Type') ?? '', 'Cache-Control': 'no-cache' };
      await copy.put(file, new Response(await response.arrayBuffer(), { headers }));
    }));
    const newest = (await copies({ complete: true })).at(-1);
    if (newest && await isSame(newest.copy, copy)) await caches.delete(name);
    else await copy.put(COMPLETE, new Response('yes'));
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
}

const openPages = () => clients.matchAll({ type: 'window' });

async function tellPages() {
  if ((await copies({ complete: true })).length > 1) for (const page of await openPages()) page.postMessage('new version');
}

let looking = null;
const lookForNewVersion = () => (looking ??= (async () => {
  // When this file itself has changed, the new one brings its own copy, maybe with files this one doesn't know.
  if (!registration.installing && !registration.waiting) await fetchCopy();
  await tellPages();
})().catch(() => {}).finally(() => { looking = null; }));

self.addEventListener('install', (event) => { self.skipWaiting(); event.waitUntil(fetchCopy()); });

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  await clients.claim(); // so a page from the very first visit also hears about new versions
  const first = await ourCaches(FIRST_PREFIX), hasLive = first.length && await (await caches.open(first.at(-1))).match('js/live.js');
  await Promise.all(first.map((name) => caches.delete(name)));
  if (!first.length) await tellPages();
  // The very first version had no live scoring, so open its pages again. Without the # part they really load again.
  // Those loads wait for this worker, so it can't wait for them.
  else if (!hasLive) for (const page of await openPages()) page.navigate(page.url.split('#')[0]).catch(() => {});
})()));

self.addEventListener('message', (event) => event.waitUntil(lookForNewVersion()));

self.addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const opensPage = request.mode === 'navigate';
  event.respondWith((async () => {
    const found = await copies({ complete: true }), used = opensPage ? found.at(-1) : found[0];
    // Now, so the other files of this page also come from the newest copy.
    if (opensPage) for (const { name } of found.slice(0, -1)) await caches.delete(name);
    const saved = await used?.copy.match(opensPage && url.pathname.endsWith('/index.html') ? './' : request, { ignoreSearch: true });
    return saved ?? fetch(request);
  })());
  if (opensPage) event.waitUntil(lookForNewVersion());
});
