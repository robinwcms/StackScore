// Small pieces used on every screen.
import { html, useLayoutEffect, useRef } from '../vendor/preact-htm.js';

export { html };
export const cx = (...names) => names.filter(Boolean).join(' ');

export const halfName = { red: 'Red', blue: 'Blue', yellow: 'Yellow', hidden: 'Hidden' };
/** Shown on the piece itself so the colors aren't the only cue. */
export const halfLetter = { red: 'R', blue: 'B', yellow: 'Y', hidden: '' };

const ICONS = {
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7',
  eye: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12 M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6',
  eyeOff: 'M4 4l16 16 M9.5 5.8A10 10 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a18 18 0 0 1-3 3.7 M6 7.5A17 17 0 0 0 2 12s3.6 6.5 10 6.5a10 10 0 0 0 4-.8',
  check: 'M5 13l4.5 4.5L19 7',
  warning: 'M12 4l9 16H3z M12 10v4.5 M12 17.3v.01',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  pencil: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z',
  back: 'M15 5l-7 7l7 7',
};
export const Icon = ({ name, label }) => html`
  <svg class="icon" viewBox="0 0 24 24" role=${label ? 'img' : null} aria-label=${label} aria-hidden=${label ? null : 'true'}><path d=${ICONS[name]} /></svg>`;

/** Red is a circle, blue a square and yellow a diamond everywhere, so nobody has to tell the colors apart. */
export const markShape = (half, props) => {
  if (half === 'red') return html`<circle cx="8" cy="8" r="7" ...${props} />`;
  if (half === 'yellow') return html`<path d="M8 0L16 8L8 16L0 8z" ...${props} />`;
  return html`<rect x="1" y="1" width="14" height="14" ...${props} />`;
};
export const PieceMark = ({ half, filled = true, big = false }) => html`
  <svg class=${cx('mark', big && 'mark-big', half, !filled && 'hollow')} viewBox="-1.5 -1.5 19 19" aria-hidden="true">${markShape(half)}</svg>`;

export const BigButton = ({ filled = false, icon, children, ...props }) => html`
  <button type="button" class=${cx('big-button', filled && 'filled')} ...${props}>${icon && html`<${Icon} name=${icon} />`}<span>${children}</span></button>`;

export const CheckNote = ({ children }) => html`<p class="check-note"><${Icon} name="eye" /><span>${children}</span></p>`;

/** A window on top of everything. Escape closes it. */
export function Dialog({ label, onClose, children, wide }) {
  const dialog = useRef();
  useLayoutEffect(() => { dialog.current.showModal(); }, []);
  return html`<dialog ref=${dialog} class=${wide ? 'wide' : null} aria-label=${label} onClose=${onClose}>${children}</dialog>`;
}

export const Confirm = ({ title, text, action, onConfirm, onClose }) => html`
  <${Dialog} label=${title} onClose=${onClose}>
    <h2>${title}</h2>
    <p class="muted">${text}</p>
    <div class="stack-gap">
      <${BigButton} filled onClick=${() => { onClose(); onConfirm(); }}>${action}<//>
      <${BigButton} onClick=${onClose}>Keep this match<//>
    </div>
  <//>`;
