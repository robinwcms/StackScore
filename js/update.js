// Opens a newly published version by itself, so nobody has to close the page and open it again.
import { model } from './model.js';

const OPENED = 'stackscore.opened-new-version', AT_MOST_EVERY = 60000; // ms
let waiting = false;  // a newer version is saved on this device
let choosing = false; // the camera or the photo library may be open

/** Only on the home screen, where everything is already saved. */
export function openNewVersion() {
  if (!waiting || choosing || model.screen !== 'home' || model.working) return;
  // Just after publishing, a server can give the old and the new version in turn. Don't go back and forth with it.
  if (Date.now() - Number(sessionStorage.getItem(OPENED)) < AT_MOST_EVERY) return;
  sessionStorage.setItem(OPENED, Date.now());
  location.reload();
}

/** Also keeps a copy of the site, so it opens in a gym without a connection. */
export function keepUpToDate() {
  const { serviceWorker } = navigator;
  if (!serviceWorker) return;
  serviceWorker.register('sw.js').catch(() => {});
  serviceWorker.addEventListener('message', () => { waiting = true; openNewVersion(); });
  addEventListener('click', ({ target }) => { choosing = target.type === 'file'; }, true);
  const look = () => serviceWorker.controller?.postMessage('look');
  look();
  // Phones keep a page open for days, so look again whenever someone comes back to it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
}
