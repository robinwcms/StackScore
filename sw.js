// Lets the site open without a connection.
//
// Pages load from a saved copy, and a fresh copy is fetched in the background for next time. A copy
// is only used once every file in it has arrived, so old and new files never mix. There is no
// version number to update: publish the files and visitors get them the second time they open the site.
const FILES = [
  './', 'style.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'js/main.js', 'js/model.js', 'js/photos.js', 'js/exif.js', 'js/storage.js', 'js/worker.js', 'js/vendor/preact-htm.js',
  'js/live.js', 'js/live-worker.js', 'js/core/finder.js', 'js/core/livelook.js', 'js/core/livemap.js',
  'js/views/common.js', 'js/views/corners.js', 'js/views/field.js', 'js/views/home.js', 'js/views/live.js', 'js/views/score.js',
  'js/core/analyzer.js', 'js/core/camera.js', 'js/core/card.js', 'js/core/colors.js', 'js/core/decoder.js',
  'js/core/field.js', 'js/core/nudge.js', 'js/core/scoring.js',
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

self.addEventListener('install', (event) => { self.skipWaiting(); event.waitUntil(fetchCopy()); });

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
