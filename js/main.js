import { render, useEffect, useReducer, useRef } from './vendor/preact-htm.js';
import { model } from './model.js';
import { removeOldPhotos } from './storage.js';
import { html } from './views/common.js';
import { Live } from './views/live.js';
import { Score } from './views/score.js';
import { Start } from './views/start.js';

function App() {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const shown = useRef(model.screen), page = useRef(), { screen } = model;
  model.listener = redraw;
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    scrollTo(0, 0);
    // So a screen reader starts at the top of the new screen.
    page.current.querySelector('h1')?.focus({ preventScroll: true });
  }, [screen]);
  return html`
    <div ref=${page} class="page">
      ${screen === 'start' && html`<${Start} />`}
      ${screen === 'live' && html`<${Live} />`}
      ${screen === 'score' && html`<${Score} />`}
    </div>`;
}

removeOldPhotos();
model.start();
const root = document.getElementById('app');
root.textContent = '';
render(html`<${App} />`, root);

// Keeps a copy of the site, so it also opens in a gym without a connection.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
