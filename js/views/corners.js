// The person drags four handles onto the corners of the field wall.
import { useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { sortCorners } from '../core/camera.js';
import { DIRECTIONS, clampCorner, describeCorner, nudge } from '../core/nudge.js';
import { model } from '../model.js';
import { loadCorners } from '../storage.js';
import { BigButton, Icon, Picture, cx, html } from './common.js';

const GUESS = [{ x: 0.05, y: 0.68 }, { x: 0.95, y: 0.68 }, { x: 0.76, y: 0.34 }, { x: 0.24, y: 0.34 }];
const SMALL = 0.005, BIG = 0.05;

export function Corners() {
  const { photo, addsAngle } = model.pending, aspect = photo.width / photo.height;
  const [corners, setCorners] = useState(() => loadCorners(aspect) ?? GUESS);
  const [selected, setSelected] = useState(0);       // the handle the arrow buttons move
  const [dragging, setDragging] = useState(null);    // { index, pointer position, corner } at the start of a drag
  const [showsArrows, setShowsArrows] = useState(false);
  const [bigSteps, setBigSteps] = useState(false);
  const [said, setSaid] = useState('');
  const stage = useRef();

  const place = (index, change) => setCorners((old) => old.map((p, i) => (i === index ? change(p) : p)));
  const move = (index, direction, step) => {
    setSelected(index);
    place(index, (p) => nudge(p, direction, step));
    setSaid(describeCorner(nudge(corners[index], direction, step)));
  };

  const grab = (index) => (event) => {
    if (event.button) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(index);
    setDragging({ index, pointer: event.pointerId, x: event.clientX, y: event.clientY, corner: corners[index] });
  };
  const drag = (event) => {
    if (!dragging || event.pointerId !== dragging.pointer) return;
    const size = stage.current.getBoundingClientRect();
    const { corner, x, y } = dragging;
    place(dragging.index, () => clampCorner({ x: corner.x + (event.clientX - x) / size.width, y: corner.y + (event.clientY - y) / size.height }));
  };
  const release = () => setDragging(null);
  const keys = (index) => (event) => {
    const direction = DIRECTIONS.find((d) => event.key === `Arrow${d[0].toUpperCase()}${d.slice(1)}`);
    if (!direction) return;
    event.preventDefault();
    move(index, direction, event.shiftKey || bigSteps ? BIG : SMALL);
  };

  const outline = sortCorners(corners).map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
  const magnified = dragging?.index ?? (showsArrows ? selected : null);

  return html`
    <main class="screen">
      <header class="bar">
        <button type="button" class="link" onClick=${() => model.go(addsAngle ? 'score' : 'home')}><${Icon} name="back" />Back</button>
        <h1 tabindex="-1">Mark the corners</h1>
      </header>
      <p class="muted">Move a handle to each outside top corner of the field wall. Any order works.</p>

      <div class="stage-room">
        <div class="stage" ref=${stage} style=${{ '--aspect': aspect }}>
          <${Picture} photo=${photo} label="Your photo of the field" />
          <svg class="outline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points=${outline} /></svg>
          ${corners.map((p, i) => html`
            <button type="button" key=${i} class=${cx('handle', magnified === i && 'active')} style=${{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
              aria-label=${`Corner ${i + 1}, ${describeCorner(p)}. Arrow keys move it.`}
              onPointerDown=${grab(i)} onPointerMove=${drag} onPointerUp=${release} onPointerCancel=${release} onKeyDown=${keys(i)}></button>`)}
        </div>
        ${magnified !== null && html`<${Loupe} photo=${photo} at=${corners[magnified]} stage=${stage} />`}
      </div>

      <div class="narrow stack-gap">
        <button type="button" class="link" aria-expanded=${String(showsArrows)} onClick=${() => setShowsArrows(!showsArrows)}>
          ${showsArrows ? 'Hide arrow buttons' : 'Use arrow buttons instead'}
        </button>
        ${showsArrows && html`
          <div class="segments" role="group" aria-label="Corner to move">
            ${corners.map((_, i) => html`<button type="button" class=${cx(selected === i && 'chosen')} aria-pressed=${String(selected === i)} onClick=${() => setSelected(i)}>Corner ${i + 1}</button>`)}
          </div>
          <div class="arrows">
            ${DIRECTIONS.map((d) => html`<${RepeatButton} key=${d} label=${`Move corner ${selected + 1} ${d}`} onPress=${() => move(selected, d, bigSteps ? BIG : SMALL)}><${Icon} name=${d} /><//>`)}
          </div>
          <label class="switch"><span>Big steps</span><input type="checkbox" checked=${bigSteps} onChange=${(e) => setBigSteps(e.target.checked)} /></label>`}
        <${BigButton} filled disabled=${!!model.working} onClick=${() => model.read(corners)}>Read the field<//>
        <p class="hidden-text" aria-live="polite">${said}</p>
      </div>
    </main>`;
}

/** Holding the button down keeps the handle moving. */
function RepeatButton({ label, onPress, children }) {
  const press = useRef(), timer = useRef();
  press.current = onPress;
  const stop = () => clearTimeout(timer.current);
  const repeat = (wait) => { timer.current = setTimeout(() => { press.current(); repeat(70); }, wait); };
  useEffect(() => stop, []);
  return html`<button type="button" aria-label=${label} onClick=${() => press.current()} onPointerDown=${() => { stop(); repeat(450); }}
    onPointerUp=${stop} onPointerLeave=${stop} onPointerCancel=${stop} onContextMenu=${(e) => e.preventDefault()}>${children}</button>`;
}

/** Shows what is under the finger, on the side away from it. */
function Loupe({ photo, at, stage }) {
  const canvas = useRef(), size = 128, zoom = 4;
  useEffect(() => {
    const sharp = Math.min(devicePixelRatio || 1, 3), context = canvas.current.getContext('2d');
    canvas.current.width = canvas.current.height = size * sharp;
    // Photo pixels across the magnifier. Never so few that it turns to blocks.
    const across = Math.max((size / zoom / stage.current.clientWidth) * photo.width, 40);
    context.fillStyle = '#000';
    context.fillRect(0, 0, size * sharp, size * sharp);
    const scale = (size * sharp) / across;
    context.drawImage(photo.canvas, (across / 2 - at.x * photo.width) * scale, (across / 2 - at.y * photo.height) * scale, photo.width * scale, photo.height * scale);
  }, [photo, at.x, at.y]);
  return html`<div class=${cx('loupe', at.x < 0.5 ? 'right' : 'left')} aria-hidden="true"><canvas ref=${canvas}></canvas></div>`;
}
