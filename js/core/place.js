// The phone's exact place, and whether it's the right one. The search in finder.js comes close, and this finishes it: the goals and
// the white tape on the floor never move, so the camera has to be where both are exactly where the picture has them.
import { add, length, solve, times, vec } from './camera.js';
import { BLUE, ColorReader, DARK, RED, pixelIndex } from './colors.js';
import { SLICES } from './decoder.js';
import { GOALS, GOAL_IDS, SIZE } from './field.js';

// How far off the search can be: millimeters along x, y and z, turns around the picture's axes, the lens and its bend.
// Video cameras with a wide view bend straight lines a lot. Phones don't.
const SLACK = [250, 250, 250, 0.03, 0.03, 0.03, 0.06, 0.2];
/** The same from one look to the next, for a phone that is held still. The lens stays the same. */
export const STEADY = [100, 100, 100, 0.03, 0.03, 0.03, 0.01, 0.02];

/**
 * Moves the camera until the goals and the tape are where the picture has them. fits says how well they are then, see proof().
 * twin says it for the same place on the opposite side of the field. There everything looks the same, except for the red and the blue goals.
 */
export function sharpen(image, start, slack = SLACK) {
  const moved = closer(image, start, slack), [before, after] = [start, moved].map((camera) => proof(image, camera)), camera = before > after ? start : moved;
  return { camera, fits: Math.max(before, after), twin: proof(image, camera.across()) };
}

function closer(image, start, slack) {
  const longest = Math.max(image.width, image.height), noise = 0.0012 * longest; // pixels
  let camera = start, total = slack.map(() => 0);
  for (let round = 0; round < 5; round++) {
    const reader = new ColorReader(image, camera), goals = findGoals(image, camera, reader);
    if (goals.length < 2) return camera;
    // Off by more than the space between two strips of tape, it could follow the wrong one. So first only the goals.
    const marks = round < 2 ? goals : [...goals, ...findTape(image, camera, reader, round === 2 ? 60 : 36)];
    let move = slack.map(() => 0);
    for (let step = 0; step < 3; step++) {
      const m = slack.map(() => new Float64Array(9)), here = camera.moved(move);
      const nudged = slack.map((s, k) => camera.moved(move.map((v, i) => v + (i === k ? s * 1e-3 : 0))));
      for (const { p, seen, across, sure } of marks) {
        const at = here.project(p), moves = nudged.map((other) => other.project(p));
        if (!at || moves.includes(null)) continue;
        const miss = [(seen.x - at.x) / noise, (seen.y - at.y) / noise], far = across ? (miss[0] * across[0] + miss[1] * across[1]) ** 2 : miss[0] ** 2 + miss[1] ** 2;
        const weight = sure / (1 + far / 20);
        // A goal shows its place in both directions, and a strip of tape only across it.
        for (const [a, b] of across ? [across] : [[1, 0], [0, 1]]) {
          const J = moves.map((q) => ((a * (q.x - at.x) + b * (q.y - at.y)) * 1e3) / noise), off = a * miss[0] + b * miss[1];
          for (let i = 0; i < 8; i++) {
            for (let j = 0; j < 8; j++) m[i][j] += weight * J[i] * J[j];
            m[i][8] += weight * J[i] * off;
          }
        }
      }
      for (let k = 0; k < 8; k++) { m[k][k] += 1; m[k][8] -= (total[k] + move[k]) / slack[k]; }
      const change = solve(m);
      if (!change) return camera;
      move = move.map((v, k) => v + change[k] * slack[k]);
    }
    camera = camera.moved(move); total = total.map((v, k) => v + move[k]);
    // Farther than the search can be off: something is wrong, so leave it as it was.
    if (goals.some(({ p }) => { const a = start.project(p), b = camera.project(p); return !a || !b || Math.hypot(a.x - b.x, a.y - b.y) > 0.03 * longest; })) return start;
  }
  return camera;
}

/**
 * How well a place holds up against the full picture. A goal adds half a point when it's exactly where it should be and costs half a
 * point when it isn't. All of the tape adds 8, or less when it's a bit off. Right places have about 9, and wrong ones hardly ever more than 3.
 */
function proof(image, camera) {
  const reader = new ColorReader(image, camera), tape = findTape(image, camera, reader, 36), inPicture = TAPE.filter(({ x, y }) => pixelIndex(image, camera.project(vec(x, y, 0))) >= 0);
  const goals = GOAL_IDS.reduce((sum, id) => (roomAbove(id, image, camera) < 0 ? sum : sum + Math.max(0, locate(id, image, camera, reader).quality) - 0.5), 0);
  const off = tape.map(({ p, seen }) => { const at = camera.project(p); return Math.hypot(at.x - seen.x, at.y - seen.y); }).sort((a, b) => a - b)[tape.length >> 1] ?? 0;
  return goals + Math.max(0, (8 * tape.length) / Math.max(inPicture.length, 100) - (750 * off) / Math.max(image.width, image.height));
}

function findGoals(image, camera, reader) {
  return GOAL_IDS.flatMap((id) => {
    if (roomAbove(id, image, camera) < 0) return [];
    const { shift, rise, quality } = locate(id, image, camera, reader), middle = GOALS[id].height * 0.45;
    if (quality < 0.5) return [];
    const { point } = makeColumn(id, camera, 80), seen = camera.project(point(shift, middle + rise));
    return seen ? [{ p: point(0, middle), seen, sure: quality * 2 }] : [];
  });
}

// Tape

// A place every 40 mm along each strip, with the direction along it. The Autonomous Line is two strips with a gap.
const TAPE = [
  ...[[1, 1, 0], [-1, -1, 0], [1, -1, 24], [-1, 1, 24]].map(([x, y, gap]) => [[330 * x, 330 * y], [1450 * x, 1450 * y], gap]),
  ...[[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => [[600 * x, 0], [0, 600 * y], 0]),
].flatMap(([[x, y], [toX, toY], gap]) => {
  const long = Math.hypot(toX - x, toY - y), a = (toX - x) / long, b = (toY - y) / long;
  return Array.from({ length: Math.floor((long - 40) / 40) }, (_, i) => ({ x: x + a * (40 + i * 40), y: y + b * (40 + i * 40), a, b, gap }));
});

/** Where the picture has the tape, up to `reach` mm beside where it should be. Robots and pins hide parts of it. */
function findTape(image, camera, reader, reach) {
  const { data } = image, [red, green, blue] = reader.gain, step = 6, edge = 60, found = [];
  const white = (x, y) => {
    const i = pixelIndex(image, camera.project(vec(x, y, 0)));
    if (i < 0) return NaN;
    const r = data[i] * red, g = data[i + 1] * green, b = data[i + 2] * blue, low = Math.min(r, g, b), high = Math.max(r, g, b);
    return high - low < 0.25 * high ? low / reader.floor : 0.8;
  };
  for (const { x, y, a, b, gap } of TAPE) {
    const line = [];
    for (let o = -reach - edge; o <= reach + edge; o += step) line.push((white(x - b * o - a * 12, y + a * o - b * 12) + white(x - b * o, y + a * o) + white(x - b * o + a * 12, y + a * o + b * 12)) / 3);
    const at = (o) => { const i = (o + reach + edge) / step; return (line[i - 1] + 2 * line[i] + line[i + 1]) / 4; };
    let best = 0, contrast = 0;
    for (let o = -reach; o <= reach; o += step) {
      const value = gap ? (at(o - gap) + at(o + gap)) / 2 - (at(o) + at(o - 2 * gap) + at(o + 2 * gap)) / 3 : at(o) - (at(o - 30) + at(o + 30)) / 2;
      if (value > contrast) { best = o; contrast = value; }
    }
    if (contrast < 0.12) continue;
    const p = vec(x, y, 0), here = camera.project(p), next = camera.project(vec(x + a * 20, y + b * 20, 0)), seen = camera.project(vec(x - b * best, y + a * best, 0));
    if (!here || !next || !seen) continue;
    const long = Math.hypot(next.x - here.x, next.y - here.y) || 1;
    found.push({ p, seen, across: [(here.y - next.y) / long, (next.x - here.x) / long], sure: 0.25 * Math.min(1, contrast / 0.3) });
  }
  return found;
}

// Goals

/** An upright strip through the middle of a goal, turned to face the camera. */
export function makeColumn(id, camera, surface) {
  const p = GOALS[id], eye = camera.position, toCamera = vec(eye.x - p.x, eye.y - p.y, 0);
  const distance = Math.max(length(toCamera), 1), u = times(toCamera, 1 / distance);
  const base = add(vec(p.x, p.y, 0), times(u, surface)), across = vec(-u.y, u.x, 0);
  return {
    tilt: eye.z / distance,   // tangent of the angle the camera looks down at this goal
    point: (along, z) => vec(base.x + across.x * along, base.y + across.y * along, z),
  };
}

/**
 * Finds the goal's own body near where it should be and returns how far off it is, in mm.
 * This soaks up most of the error in where the phone is thought to be.
 */
export function locate(id, image, camera, reader) {
  const goal = GOALS[id], column = makeColumn(id, camera, 80);
  const cell = 8, side = 30, below = 16, tall = Math.max(Math.trunc((goal.height * 0.6) / cell), 4);
  const columns = side * 2 + 1, rows = below + Math.trunc((goal.height * 0.6) / cell) + 9;
  const wanted = goal.kind === 'red' ? RED : goal.kind === 'blue' ? BLUE : DARK;
  // sums[r][c]: how many cells above row r and left of column c have the color. That makes the sum over any rectangle quick.
  const wide = columns + 1, sums = new Float64Array((rows + 1) * wide);
  for (let row = 0; row < rows; row++) {
    for (let col = 0, line = 0; col < columns; col++) {
      const at = pixelIndex(image, camera.project(column.point((col - side) * cell, (row - below + 0.5) * cell)));
      if (at >= 0 && reader.tint(at) === wanted) line += 1;
      sums[(row + 1) * wide + col + 1] = sums[row * wide + col + 1] + line;
    }
  }
  const mean = (u0, u1, z0, z1) => {
    const left = Math.max(u0 + side, 0), right = Math.min(u1 + side + 1, columns), top = Math.max(z0 + below, 0), end = Math.min(z1 + below + 1, rows);
    if (left >= right || top >= end) return 0;
    return (sums[end * wide + right] - sums[top * wide + right] - sums[end * wide + left] + sums[top * wide + left]) / ((right - left) * (end - top));
  };
  let best = { shift: 0, rise: 0, quality: -1 };
  for (let du = -9; du <= 9; du++) {
    for (let dz = -7; dz <= 7; dz++) {
      const inside = mean(du - 7, du + 7, dz + 1, dz + tall), under = mean(du - 7, du + 7, dz - 5, dz - 1);
      const left = mean(du - 17, du - 12, dz + 1, dz + tall), right = mean(du + 12, du + 17, dz + 1, dz + tall);
      const quality = inside - 0.4 * under - 0.3 * left - 0.3 * right - 0.0012 * (du * du + dz * dz);
      if (quality > best.quality) best = { shift: du * cell, rise: dz * cell, quality };
    }
  }
  return best;
}

/** How many pin heights of clear picture there are above a goal's rim, or -1 when the goal isn't completely in the picture. */
export function roomAbove(id, { width, height }, camera) {
  const goal = GOALS[id], edge = Math.max(width, height) * 0.01;
  const inside = (z) => {
    const p = camera.project(vec(goal.x, goal.y, z));
    return p !== null && p.x > edge && p.y > edge && p.x < width - edge && p.y < height - edge;
  };
  if (!inside(0) || !inside(goal.height)) return -1;
  let room = 0;
  while (room <= SLICES && inside(goal.height + SIZE.pinHalfHeight * (room + 1))) room += 1;
  return room;
}
