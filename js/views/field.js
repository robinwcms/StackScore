// Drawings of the field and its stacks.
import { GOALS, GOAL_IDS, QUADRANTS, SIZE, ZONES, goalsIn, goalsLeftToRight, isQuadrant, outward, zoneName } from '../core/field.js';
import { countZone, endsOpen, stackOf, toggleOf, yellowOwner } from '../core/scoring.js';
import { robotsToDraw, stateOf, zoneNeedsLook } from '../core/match.js';
import { Icon, cx, halfLetter, halfName, html, markShape } from './common.js';

/** How many pin halves tall each goal is drawn, close to the real proportions. */
const goalUnits = { center: 2.2, neutral: 1.6, red: 1, blue: 1 };

/** Wide at one end and narrow at the other, like half a pin. */
const taper = (x, y, w, h, wideAtBottom) => {
  const inset = w * 0.2, top = wideAtBottom ? inset : 0, bottom = wideAtBottom ? 0 : inset;
  return `M${x + top} ${y}H${x + w - top}L${x + w - bottom} ${y + h}H${x + bottom}z`;
};

/** How many halves tall a stack is, with the empty clear half of a cup on top. */
const levels = (halves) => halves.length + (endsOpen(halves) ? 1 : 0);

/** The pins and cups of a stack. `bottom` is where the lowest one stands. */
export const pins = (halves, center, bottom, unit, width, gap, letters) => (endsOpen(halves) ? [...halves, 'clear'] : halves).map((half, i) => {
  const y = bottom - (i + 1) * (unit + gap);
  return html`
    <path class=${cx('pin', half)} d=${taper(center - width / 2, y, width, unit, i % 2 === 0)} />
    ${letters && unit >= 11 && halfLetter[half] && html`<text class=${cx('letter', half)} x=${center} y=${y + unit * 0.75} font-size=${unit * 0.68}>${halfLetter[half]}</text>`}`;
});

export function describeStack(halves) {
  const visible = halves.filter((h) => h !== 'hidden');
  return visible.length ? `From the bottom: ${visible.map((h) => halfName[h]).join(', ')}` : 'No scoring pins';
}

/** A goal with its stack. */
export function StackGlyph({ halves, kind, unit = 15, decorative = false }) {
  const width = unit * 3 + 2, base = unit * goalUnits[kind], height = levels(halves) * (unit + 1) + base + 2, top = height - base - 1;
  return html`
    <svg class="glyph" width=${width} height=${height} viewBox=${`0 0 ${width} ${height}`} role=${decorative ? null : 'img'}
      aria-label=${decorative ? null : describeStack(halves)} aria-hidden=${decorative ? 'true' : null}>
      ${pins(halves, width / 2, top, unit, unit * 1.9, 1, true)}
      <path class=${cx('goal', kind)} d=${taper(1, top, unit * 3, base, true)} />
    </svg>`;
}

// The whole field from above, red station on the left

const MAP = 360, MARGIN = 18, FLOOR = MAP - MARGIN * 2, PER_MM = FLOOR / (SIZE.floorHalfWidth * 2);
const at = (x, y) => [MAP / 2 + x * PER_MM, MAP / 2 - y * PER_MM];
const polygon = (points) => points.map((p) => at(...p).join()).join(' ');
const DIAMOND = [[0, 600], [600, 0], [0, -600], [-600, 0]];

/** The triangle a quadrant covers, or the Midfield diamond. */
function zoneShape(zone) {
  if (!isQuadrant(zone)) return polygon(DIAMOND);
  const wall = SIZE.floorHalfWidth, out = outward[zone];
  // u runs along the wall, v from the center out to it.
  return polygon([[-wall, wall], [wall, wall], [300, 300], [0, 600], [-300, 300]].map(([u, v]) => [out.x * v + out.y * u, out.y * v - out.x * u]));
}

const line = (x1, y1, x2, y2) => { const [a, b] = at(x1, y1), [c, d] = at(x2, y2); return `M${a} ${b}L${c} ${d}`; };
const W = SIZE.floorHalfWidth;
/** Single lines on one diagonal, the doubled Autonomous Line on the other. */
const FIELD_LINES = [
  line(300, 300, W, W), line(-300, -300, -W, -W),
  ...[-45, 45].flatMap((gap) => [
    line(-300 + gap, 300 + gap, -W + 45 + gap, W - 45 + gap), line(300 + gap, -300 + gap, W - 45 + gap, -W + 45 + gap)]),
].join('');
const SEAMS = [1, 2, 3, 4, 5].map((i) => { const o = MARGIN + (FLOOR / 6) * i; return `M${o} ${MARGIN}V${MAP - MARGIN}M${MARGIN} ${o}H${MAP - MARGIN}`; }).join('');

/**
 * status: only while the camera is on. Gives 'unseen', 'old', 'check' or 'fresh' for a goal or toggle, and each one
 * is drawn that way, larger and without the numbers. Otherwise a dot marks the parts of the field that need a check.
 */
export function FieldMap({ match, open, status = null }) {
  const state = stateOf(match);
  return html`
    <svg class="map" viewBox=${`0 0 ${MAP} ${MAP}`} role="group" aria-label="The field from above">
      <rect class="tile" x=${MARGIN} y=${MARGIN} width=${FLOOR} height=${FLOOR} />
      <path class="seams" d=${SEAMS} />
      ${ZONES.map((zone) => html`
        <polygon key=${zone} class=${cx('zone', yellowOwner(state, zone))} points=${zoneShape(zone)} role="button" tabindex="0" aria-label=${describeZone(match, zone, status)}
          data-zone=${zone} onClick=${() => open(zone)}
          onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(zone); } }} />`)}
      <g class="drawing" aria-hidden="true">
        <path class="lines" d=${FIELD_LINES} /><polygon class="lines" points=${polygon(DIAMOND)} />
        <rect class="wall" x=${MARGIN - 1.5} y=${MARGIN - 1.5} width=${FLOOR + 3} height=${FLOOR + 3} />
        <path class="station red" d=${`M${MARGIN - 1.5} ${MARGIN - 3}V${MAP - MARGIN + 3}`} />
        <path class="station blue" d=${`M${MAP - MARGIN + 1.5} ${MARGIN - 3}V${MAP - MARGIN + 3}`} />
        ${QUADRANTS.map((q) => toggleShape(state, q, status?.(q)))}
        ${!status && QUADRANTS.map((q) => zoneLabel(state, q, zoneNeedsLook(match, q)))}
        ${robotsToDraw(match).map((robot) => {
          const [x, y] = at(robot.x, robot.y), size = 230 * PER_MM;
          return html`<rect class=${cx('robot', robot.side)} x=${x - size / 2} y=${y - size / 2} width=${size} height=${size} rx=${size * 0.22} />`;
        })}
        ${GOAL_IDS.map((id) => mapGoal(state, id, status?.(id)))}
      </g>
    </svg>`;
}

function toggleShape(state, quadrant, look) {
  const out = outward[quadrant], long = SIZE.toggleHalfLength * 2 * PER_MM, thick = look ? 15 : 11;
  const [x, y] = at(out.x * W + out.x * 9 / PER_MM, out.y * W + out.y * 9 / PER_MM), w = out.x ? thick : long, h = out.x ? long : thick;
  return html`
    <g class=${look}>
      <rect class=${cx('toggle', toggleOf(state, quadrant))} x=${x - w / 2} y=${y - h / 2} width=${w} height=${h} rx="3" />
      ${mark(look, x, y, out.x ? [0, -h / 2] : [w / 2, 0])}
    </g>`;
}

function mapGoal(state, id, look) {
  const goal = GOALS[id], [x, y] = at(goal.x, goal.y), halves = stackOf(state, id), size = look ? 1.45 : 1, room = 390 * PER_MM * size;
  return html`
    <g class=${look}>
      <circle class=${cx('goal', goal.kind)} cx=${x} cy=${y} r=${10.5 * size} />
      ${pins(halves, x, y, Math.min(6 * size, room / Math.max(levels(halves), 1)), 14 * size, 0.5, false)}
      ${mark(look, x, y, [11 * size, -8 * size])}
    </g>`;
}

/** A question mark on what the live camera hasn't seen yet, and a dot on what needs a check. */
const mark = (look, x, y, [dx, dy]) =>
  look === 'unseen' ? html`<text class="map-question" x=${x} y=${y + 6.5}>?</text>` : look === 'check' && html`<circle class="dot" cx=${x + dx} cy=${y + dy} r="7" />`;

function zoneLabel(state, zone, marked) {
  const out = outward[zone], [x, y] = at(out.x * 1270, out.y * 1270), count = countZone(state, zone);
  return html`
    <g transform=${`translate(${x} ${y})`}>
      ${marked && html`<circle class="dot" cx="-33" cy="-8" r="4" />`}
      <text class="map-name" y="-4">${zoneName[zone]}</text>
      ${['red', 'blue', 'yellow'].map((half, i) => html`
        <g transform=${`translate(${(i - 1) * 25 - 11} 4)`}><g class=${cx('map-mark', half)} transform="scale(.52)">${markShape(half)}</g><text class="map-count" x="10.5" y="8.3">${count[half]}</text></g>`)}
    </g>`;
}

function describeZone(match, zone, status) {
  const state = stateOf(match), count = countZone(state, zone), quadrant = isQuadrant(zone);
  const looks = status ? [...goalsIn(zone), ...(quadrant ? [zone] : [])].map(status) : [], unseen = looks.filter((look) => look === 'unseen').length;
  const rest = quadrant ? `${toggleOf(state, zone)} toggle` : `robots: ${state.robots.red} red, ${state.robots.blue} blue`;
  const asks = status ? looks.includes('check') : zoneNeedsLook(match, zone);
  return `${zoneName[zone]}: ${count.red} red, ${count.blue} blue, ${count.yellow} yellow, ${rest}${unseen ? `, ${unseen} not seen yet` : ''}${asks ? ', needs a check' : ''}`;
}

/**
 * One part of the field from inside it, looking out at the wall: the toggle on top and its goals below.
 * The highlighted goal is where the + buttons put the next pin.
 */
export function ZoneScene({ zone, state, selected, select }) {
  const quadrant = isQuadrant(zone), room = quadrant ? 126 : 150;
  const robots = (side) => html`<div class="scene-robots" aria-hidden="true">${Array.from({ length: state.robots[side] }, () => html`<i class=${side}></i>`)}</div>`;
  return html`
    <div class="scene">
      ${quadrant && html`<div class="scene-wall" aria-hidden="true"><i class=${toggleOf(state, zone)}></i></div>`}
      <div class="scene-goals" style=${{ '--room': `${room}px` }}>
        ${!quadrant && robots('red')}
        ${goalsLeftToRight(zone).map((id) => {
          const halves = stackOf(state, id), { kind, name } = GOALS[id], chosen = quadrant && id === selected;
          // Shrink tall stacks so the top pin always stays in view.
          const unit = Math.min(15, (room - 2 - levels(halves)) / (levels(halves) + goalUnits[kind]));
          return html`
            <button type="button" key=${id} class=${cx('scene-goal', chosen && 'chosen')} aria-pressed=${quadrant ? String(chosen) : null} data-goal=${id}
              title=${quadrant ? 'New pins go on this goal' : null} onClick=${() => select(id)}>
              <${StackGlyph} halves=${halves} kind=${kind} unit=${unit} />
              <span>${chosen && html`<${Icon} name="plus" />`}${name}</span>
            </button>`;
        })}
        ${!quadrant && robots('blue')}
      </div>
    </div>`;
}
