// Lets the site open without a connection.
//
// Pages load from a saved copy, and a fresh copy is fetched in the background for next time. A copy
// is only used once every file in it has arrived, so old and new files never mix. There is no
// version number to update: publish the files and visitors get them the second time they open the site.
const FILES = [
  './', 'style.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'js/main.js', 'js/model.js', 'js/storage.js', 'js/live.js', 'js/live-worker.js', 'js/vendor/preact-htm.js',
  'js/views/common.js', 'js/views/field.js', 'js/views/live.js', 'js/views/score.js', 'js/views/start.js',
  'js/core/analyzer.js', 'js/core/camera.js', 'js/core/colors.js', 'js/core/decoder.js', 'js/core/field.js',
  'js/core/finder.js', 'js/core/livelook.js', 'js/core/match.js', 'js/core/scoring.js',
];
// Other GitHub Pages sites of the same account share this storage, so only touch our own.
const PREFIX = 'stackscore-copy-', COMPLETE = 'complete';

/** The newest complete copy, or undefined. */
async function currentCopy() {
  const names = (await caches.keys()).filter((n) => n.startsWith(PREFIX)).sort().reverse();
  for (const name of names) {
    const copy = await caches.open(name);
    if (await copy.match(COMPLETE)) return { name, copy };
  }
}

async function fetchCopy() {
  const name = PREFIX + Date.now(), copy = await caches.open(name);
  try {
    // no-cache asks the server whether each file changed, and only downloads the ones that did.
    await copy.addAll(FILES.map((file) => new Request(file, { cache: 'no-cache' })));
    await copy.put(COMPLETE, new Response('yes'));
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
  for (const old of await caches.keys()) if (old.startsWith(PREFIX) && old < name) await caches.delete(old);
}

let updating = null;
/** Waits a little, so a page that is still loading gets all its files from one copy. */
const updateSoon = () => (updating ??= new Promise((done) => setTimeout(done, 5000)).then(fetchCopy).catch(() => {}).finally(() => { updating = null; }));

let replaces = false; // whether an older version was here before this one
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil((async () => { replaces = !!(await currentCopy()); await fetchCopy(); })());
});

// This only runs after this file has changed, for example because the site has other screens now. Someone on the first
// screen has nothing to lose, so they get the new version right away. Everyone else gets it the next time.
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  await self.clients.claim();
  if (!replaces) return;
  // Without await: the page can only load once this is done, so waiting for it here would never end.
  for (const page of await self.clients.matchAll({ type: 'window' })) if (!new URL(page.url).hash) page.navigate(page.url).catch(() => {});
})()));

self.addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const opensPage = request.mode === 'navigate';
  if (opensPage) event.waitUntil(updateSoon());
  event.respondWith((async () => {
    const saved = await (await currentCopy())?.copy.match(opensPage && url.pathname.endsWith('/index.html') ? './' : request, { ignoreSearch: true });
    return saved ?? fetch(request);
  })());
});
