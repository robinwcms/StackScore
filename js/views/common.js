// Small pieces used on every screen.
import { html, useEffect, useLayoutEffect, useRef } from '../vendor/preact-htm.js';
import { model } from '../model.js';

export { html };
export const cx = (...names) => names.filter(Boolean).join(' ');

export const halfName = { red: 'Red', blue: 'Blue', yellow: 'Yellow', hidden: 'Hidden' };
/** Shown on the piece itself so the colors aren't the only cue. */
export const halfLetter = { red: 'R', blue: 'B', yellow: 'Y', hidden: '' };

const ICONS = {
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7',
  picture: 'M4 5h16v14H4z M4 16l5-5l4 4l2-2l5 4 M15.5 8.5v.01',
  live: 'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6',
  eye: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12 M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6',
  eyeOff: 'M4 4l16 16 M9.5 5.8A10 10 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a18 18 0 0 1-3 3.7 M6 7.5A17 17 0 0 0 2 12s3.6 6.5 10 6.5a10 10 0 0 0 4-.8',
  check: 'M5 13l4.5 4.5L19 7',
  warning: 'M12 4l9 16H3z M12 10v4.5 M12 17.3v.01',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  pencil: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z',
  back: 'M15 5l-7 7l7 7',
  turn: 'M19 12a7 7 0 1 1-2.5-5.4 M17 2.5v4.5h-4.5',
  left: 'M19 12H5 M11 6l-6 6l6 6',
  right: 'M5 12h14 M13 6l6 6l-6 6',
  up: 'M12 19V5 M6 11l6-6l6 6',
  down: 'M12 5v14 M6 13l6 6l6-6',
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

export const BigButton = ({ filled = false, icon, detail, children, ...props }) => html`
  <button type="button" class=${cx('big-button', filled && 'filled')} ...${props}>${icon && html`<${Icon} name=${icon} />`}<span>${children}${detail && html`<small>${detail}</small>`}</span></button>`;

/** A phone or a tablet, which has a camera to point at the field. */
export const isHandheld = () => matchMedia('(any-pointer: coarse)').matches;

export const CheckNote = ({ children }) => html`<p class="check-note"><${Icon} name="eye" /><span>${children}</span></p>`;

/** Part of a photo, or all of it. */
export function Picture({ photo, rect, label }) {
  const canvas = useRef();
  const x = rect ? Math.floor(rect.x) : 0, y = rect ? Math.floor(rect.y) : 0;
  const w = rect ? Math.ceil(rect.x + rect.width) - x : photo.width, h = rect ? Math.ceil(rect.y + rect.height) - y : photo.height;
  const scale = Math.min(1, 1600 / Math.max(w, h));
  useEffect(() => {
    const target = canvas.current;
    target.width = Math.round(w * scale);
    target.height = Math.round(h * scale);
    const context = target.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(photo.canvas, x, y, w, h, 0, 0, target.width, target.height);
  }, [photo, x, y, w, h]);
  return html`<canvas ref=${canvas} class="picture" style=${{ aspectRatio: `${w} / ${h}` }} role=${label ? 'img' : null} aria-label=${label} aria-hidden=${label ? null : 'true'}></canvas>`;
}

/** The cut-out of a photo that a reading came from, or null. */
export function cropFor(info) {
  const photo = info && info.photo !== null ? model.photos[info.photo] : null;
  return photo && info.crop ? { photo, rect: info.crop } : null;
}

/** "Take a photo" and "Choose a photo", used for the first photo and for extra angles. */
export function PhotoButtons({ addsAngle = false, filled = !addsAngle }) {
  const camera = useRef(), library = useRef(), hasCamera = isHandheld();
  // Extra photos of the same match are called angles. The first one is just a photo.
  const isAngle = addsAngle && model.card.photoCount > 0;
  const chosen = (event) => {
    const [file] = event.target.files;
    event.target.value = '';   // so the same photo can be chosen again
    if (file) model.open(file, addsAngle);
  };
  return html`
    <div class="stack-gap">
      ${hasCamera && html`<${BigButton} filled=${filled} icon="camera" onClick=${() => camera.current.click()}>${isAngle ? 'Take another angle' : 'Take a photo'}<//>`}
      <${BigButton} filled=${filled && !hasCamera} icon="picture" onClick=${() => library.current.click()}>${isAngle ? 'Choose another angle' : 'Choose a photo'}<//>
      <input ref=${camera} type="file" accept="image/*" capture="environment" hidden onChange=${chosen} data-input="camera" />
      <input ref=${library} type="file" accept="image/*" hidden onChange=${chosen} data-input="library" />
    </div>`;
}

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
