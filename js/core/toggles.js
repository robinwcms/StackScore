// Reads the toggles, the four bars on the walls.
import { vec } from './camera.js';
import { OUTSIDE, YELLOW, pixelIndex } from './colors.js';
import { SIZE, outward, toggleSides } from './field.js';

const COLORS = ['red', 'blue', 'yellow'], [ACROSS, HALF] = [SIZE.toggleSide / Math.sqrt(3), SIZE.toggleSide / 2];
// The three edges of the bar, seen from its end: how far out and how far up from its middle.
const INNER = [-ACROSS, 0], UPPER = [ACROSS / 2, HALF], LOWER = [ACROSS / 2, -HALF];
// The place of the phone is never perfect, so the bar may show up beside where it should be (in mm), and a little askew.
const RANGE = 110, LEANS = [0, -0.025, 0.025, -0.05, 0.05];

/**
 * Looks for the bar on the wall, with the sides the phone can see from where it is, and tries all three colors it can be
 * set to. From above the field that is the side that counts. From low down outside it's the outer side, and the order of
 * the colors gives the answer.
 */
export function readToggle(quadrant, image, camera, reader) {
  const out = outward[quadrant], along = { x: -out.y, y: out.x }, middle = SIZE.toggleOut;
  const eye = camera.position, o = eye.x * out.x + eye.y * out.y - middle, h = eye.z - SIZE.toggleHeight, far = Math.hypot(o, h);
  // Lines run along the bar. `up` goes from one to the next: square to the line of sight, and up in the picture.
  const up = o < 0 ? [h / far, -o / far] : [-h / far, o / far], place = ([a, b]) => a * up[0] + b * up[1];
  const point = (u, w) => { const d = middle + w * up[0]; return vec(out.x * d + along.x * u, out.y * d + along.y * u, SIZE.toggleHeight + w * up[1]); };
  const [a, b, c] = [point(-150, 0), point(150, 0), point(0, 30)].map((p) => camera.project(p));
  if (!a || !b || !c) return { color: 'yellow', confidence: 0, note: 'Outside the picture' };
  const pixel = (30 * Math.hypot(b.x - a.x, b.y - a.y)) / Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)); // how many mm it covers

  // The sides that can be seen, from high to low in the picture.
  const sides = [
    { name: 'inside', edges: [INNER, UPPER], faces: 0.866 * (h - HALF) - 0.5 * (o - ACROSS / 2) },
    { name: 'outside', edges: [UPPER, LOWER], faces: o - ACROSS / 2 },
    { name: 'under', edges: [INNER, LOWER], faces: -0.866 * h - 0.5 * (o + ACROSS) },
  ].filter((side) => side.faces > 0).map(({ name, edges }) => {
    const [low, high] = edges.map(place).sort((x, y) => x - y), clear = Math.min(1, (high - low) / pixel / 4);
    // The side below the bar lies in its own shadow.
    return { name, low, high, clear, counts: clear * (name === 'under' ? 0.5 : 1) };
  }).filter((side) => side.high - side.low > 0.8 * pixel).sort((x, y) => y.high - x.high);
  const inner = sides.find((side) => side.name === 'inside'), direct = inner && inner.high - inner.low >= 2 * pixel;

  const all = readLines((u, w) => pixelIndex(image, camera.project(point(u, w))), image.data, reader, RANGE + 60 + 4 * pixel, Math.max(3, pixel / 2));
  if (!all) return { color: 'yellow', confidence: 0, note: 'Outside the picture' };
  const best = {};
  for (const mean of all) for (let shift = -RANGE; shift <= RANGE; shift += mean.step) {
    const top = sides[0].high + shift, bottom = sides.at(-1).low + shift;
    // Color both above and below the bar is something in front of it, like a robot or a banner.
    const above = mean(top + 4 * pixel, top + 4 * pixel + 25), below = mean(bottom - 4 * pixel - 25, bottom - 4 * pixel);
    const parts = sides.map(({ low, high }) => {
      const inset = Math.min(0.6 * pixel, (high - low) * 0.3), part = mean(low + shift + inset, high + shift - inset);
      for (const color of COLORS) part[color] = Math.max(0, part[color] - Math.min(above[color] + above.hidden[color], below[color] + below.hidden[color]));
      return part;
    });
    // A camera makes bright things a bit bigger, so this leaves a gap.
    const over = mean(top + 3 * pixel, top + 5 * pixel), under = mean(bottom - 5 * pixel, bottom - 3 * pixel);
    for (const color of COLORS) {
      const shows = toggleSides(quadrant, color);
      let sum = 0, weight = 0;
      sides.forEach(({ name, counts }, i) => {
        const own = shows[name], others = COLORS.reduce((n, other) => n + (other === own ? 0 : parts[i][other]), 0);
        sum += counts * (parts[i][own] + 0.35 * parts[i].hidden[own] - 0.9 * others); weight += counts;
      });
      // The bar ends where it should, so its color isn't there just above and below it.
      const spill = over[shows[sides[0].name]] + under[shows[sides.at(-1).name]];
      const value = sum / weight - 0.3 * spill - 0.12 * (shift / 80) ** 2;
      if (!best[color] || value > best[color].value) best[color] = { value, parts, shows };
    }
  }
  const [color, second] = COLORS.slice().sort((x, y) => best[y].value - best[x].value), { value, parts, shows } = best[color], lead = value - best[second].value;
  if (!(value > 0.12)) return { color: 'yellow', confidence: 0.1, note: "Couldn't see the toggle" };
  const strength = Math.max(...sides.map((side, i) => side.clear * parts[i][shows[side.name]]));
  const confidence = Math.min(1, strength * 1.15) * Math.min(1, lead / 0.35);
  if (confidence < 0.5) return { color, confidence, note: 'Partly blocked or hard to read' };
  return { color, confidence, note: direct ? null : 'Seen from outside the wall' };
}

const GAP = 10, BAR = 28, [FROM, TO] = [38, 47], WIDE = 2 * TO + 1; // columns are 10 mm apart: 28 to each side for the bar, and 38 to 47 are just past its ends

/**
 * Reads the lines along the bar, from `reach` mm below its middle to as far above. Returns a function for each lean:
 * mean(from, to) says how much of the lines between those heights is each color. `hidden` is color that can't be told
 * from what is behind the bar. Returns null when too little of the bar is in the picture.
 */
function readLines(at, data, reader, reach, step) {
  const most = Math.ceil(reach / step), extra = Math.ceil((Math.max(...LEANS) * TO * GAP) / step), rows = 2 * (most + extra) + 1;
  const spots = new Int32Array(rows * WIDE), tints = new Uint8Array(rows * WIDE);
  for (let row = 0, i = 0; row < rows; row++) for (let col = -TO; col <= TO; col++, i++) {
    spots[i] = Math.abs(col) > BAR && Math.abs(col) < FROM ? -1 : at(col * GAP, (row - most - extra) * step);
    tints[i] = reader.tint(spots[i]);
  }
  let seen = 0;
  const all = LEANS.map((lean) => {
    const count = 2 * most + 1, sums = new Float64Array((count + 1) * 6);
    for (let line = 0; line < count; line++) {
      const cell = (col) => (line + extra + Math.round((lean * col * GAP) / step)) * WIDE + col + TO, found = COLORS.map(() => [0, 0, 0, 0]);
      let inPicture = 0;
      for (let col = -BAR; col <= BAR; col++) {
        const i = cell(col), p = spots[i], tint = tints[i];
        if (tint === OUTSIDE) continue;
        inPicture += 1;
        if (tint <= YELLOW) { const sum = found[tint]; for (let k = 0; k < 3; k++) sum[k] += data[p + k]; sum[3] += 1; }
      }
      if (lean === 0) seen = Math.max(seen, inPicture / (2 * BAR + 1));
      // A bar that is partly outside the picture counts for the part that isn't.
      const whole = Math.max(inPicture, 0.35 * (2 * BAR + 1));
      for (let k = 0; k < 6; k++) sums[(line + 1) * 6 + k] = sums[line * 6 + k];
      found.forEach(([r, g, b, n], k) => {
        if (!n) return;
        // Color that carries on past an end of the bar is the gym floor or a person behind it.
        const goesOn = [-1, 1].some((side) => {
          let there = 0, same = 0;
          for (let col = FROM; col <= TO; col++) { const p = spots[cell(side * col)]; if (p >= 0) { there += 1; if (reader.difference(data[p], data[p + 1], data[p + 2], r / n, g / n, b / n) < 0.3) same += 1; } }
          return same * 2 > there;
        });
        sums[(line + 1) * 6 + k + (goesOn ? 3 : 0)] += n / whole;
      });
    }
    const mean = (from, to) => {
      const first = Math.min(Math.max(Math.round(from / step) + most, 0), count - 1), last = Math.min(Math.max(Math.round(to / step) + most, first), count - 1), n = last - first + 1;
      const [red, blue, yellow, r, b, y] = Array.from({ length: 6 }, (_, k) => (sums[(last + 1) * 6 + k] - sums[first * 6 + k]) / n);
      return { red, blue, yellow, hidden: { red: r, blue: b, yellow: y } };
    };
    return Object.assign(mean, { step });
  });
  return seen > 0.35 ? all : null;
}
