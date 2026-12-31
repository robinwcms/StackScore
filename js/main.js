import { render, useEffect, useReducer, useRef } from './vendor/preact-htm.js';
import { model } from './model.js';
import { startReader } from './photos.js';
import { BigButton, Dialog, html } from './views/common.js';
import { Corners } from './views/corners.js';
import { Home } from './views/home.js';
import { Live } from './views/live.js';
import { Score } from './views/score.js';

function App() {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const shown = useRef(model.screen), page = useRef();
  model.listener = redraw;
  const { screen, working, error } = model;
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    scrollTo(0, 0);
    // So a screen reader starts at the top of the new screen.
    page.current.querySelector('h1')?.focus({ preventScroll: true });
  }, [screen]);
  return html`
    <div ref=${page} class="page" inert=${!!working}>
      ${screen === 'home' && html`<${Home} />`}
      ${screen === 'live' && html`<${Live} />`}
      ${screen === 'corners' && html`<${Corners} key=${model.pending} />`}
      ${screen === 'score' && html`<${Score} />`}
    </div>
    <div class="working" role="status">${working && html`<div><i class="spinner"></i>${working}</div>`}</div>
    ${error && html`
      <${Dialog} label="Something went wrong" onClose=${() => model.set({ error: null })}>
        <p>${error}</p>
        <${BigButton} filled onClick=${() => model.set({ error: null })}>OK<//>
      <//>`}`;
}

startReader();
model.start();
const root = document.getElementById('app');
root.textContent = '';
render(html`<${App} />`, root);

// Keeps a copy of the site, so it also opens in a gym without a connection.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
