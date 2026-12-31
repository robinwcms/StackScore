// Reads the goals and toggles from one camera picture.
//
// They never move, so they don't have to be found. Where the phone is gives the exact strip of pixels
// above each goal, and the strip is then matched against stacks that can really be built. robots.js does the robots.
import { checkTop } from './behind.js';
import { fromLine, vec } from './camera.js';
import { BLUE, ColorReader, OUTSIDE, RED, TINT, YELLOW, colorOf, count, newSlice, pixelIndex, scaled, shareOf } from './colors.js';
import { SLICES, decode } from './decoder.js';
import { GOALS, GOAL_IDS, QUADRANTS, SIZE, outward, toggleSides } from './field.js';
import { locate, makeColumn, roomAbove } from './place.js';
import { findRobots, isBehind } from './robots.js';

const BLOCKED = 'Something may be blocking this goal', HARD = 'Colors were hard to read';
export const MAYBE_EMPTY = 'An empty goal looks the same from here', BEHIND = 'Something behind it looks like part of its stack', STEEP = 'The top hides the rest from this high up';

/**
 * image: { width, height, data } like ImageData. camera: exactly where the phone is, from place.js.
 * Goals that aren't completely in the picture are left out. For the others, `room` is how many pin
 * heights of clear picture there are above the goal's rim.
 */
export function readField(image, camera) {
  const reader = new ColorReader(image, camera), goals = {}, eye = camera.position;
  // From far to near, because a far stack can stick out above a near one.
  const distance = (id) => Math.hypot(GOALS[id].x - eye.x, GOALS[id].y - eye.y);
  const order = GOAL_IDS.slice().sort((a, b) => distance(b) - distance(a)), toggles = Object.fromEntries(QUADRANTS.map((q) => [q, readToggle(q, image, camera, reader)]));
  for (const id of order) {
    const room = roomAbove(id, image, camera);
    if (room >= 0) goals[id] = { ...readGoal(id, image, camera, reader, room, goals, toggles), room };
  }
  const robots = findRobots(image, camera, reader, goals);
  // Whatever stands in front of a goal can look like its stack.
  order.forEach((id, i) => {
    if (!goals[id]) return;
    if (order.slice(i + 1).some((near) => hiddenShare(id, near, goals, camera) > 0.3)) Object.assign(goals[id], { confidence: 0, note: BLOCKED });
    else if (goals[id].note === null && robots.found.some((robot) => isBehind(eye, robot, GOALS[id], 250))) goals[id].note = HARD;
  });
  return { goals, toggles, robots, camera };
}

/** How much of a goal and its stack is behind another goal with its stack, from 0 to 1. */
function hiddenShare(id, near, goals, camera) {
  const at = (goal, z) => camera.project(vec(goal.x, goal.y, z)), front = GOALS[near], eye = camera.position, scale = camera.focal / Math.hypot(front.x - eye.x, front.y - eye.y, eye.z);
  const foot = at(front, 0), rim = at(front, front.height), top = at(front, front.height + (goals[near]?.halves.length ?? 2) * SIZE.pinHalfHeight);
  if (!foot || !rim || !top) return 0;
  const tall = GOALS[id].height + goals[id].halves.length * SIZE.pinHalfHeight, steps = 16;
  let hidden = 0;
  for (let i = 0; i < steps; i++) {
    const p = at(GOALS[id], ((i + 0.5) / steps) * tall);
    if (p && (fromLine(p.x, p.y, foot, rim) < 70 * scale || fromLine(p.x, p.y, rim, top) < 36 * scale)) hidden += 1;
  }
  return hidden / steps;
}

// Stacks

/** How much of a goal's own body shows its color. */
function bodyTint(id, image, camera, reader) {
  const column = makeColumn(id, camera, 70), e = newSlice();
  let total = 0;
  for (let z = 15; z <= GOALS[id].height * 0.8; z += 8) {
    for (let u = -40; u <= 40; u += 8) {
      total += 1;
      const at = pixelIndex(image, camera.project(column.point(u, z)));
      if (at < 0) continue;
      e.seen += 1;
      count(reader.tint(at), e);
    }
  }
  return scaled(e, 1 / Math.max(total, 1));
}

function readGoal(id, image, camera, reader, room, others, toggles) {
  const goal = GOALS[id], column = makeColumn(id, camera, 22), half = SIZE.pinHalfHeight, top = goal.height;
  // Looking down by more than 66 degrees, the top of a stack covers everything under it.
  if (column.tilt > 2.25) return { halves: [], confidence: 0, note: STEEP };
  const anchor = locate(id, image, camera, reader), anchored = anchor.quality > 0.5;

  // Flatten the strip above the goal into a small grid of tints, 5 mm per cell.
  const cell = 5, reach = 46, low = 220, columns = reach * 2 + 1;
  const rows = Math.trunc((low + 110 + half * SLICES) / cell);
  const grid = new Uint8Array(rows * columns).fill(OUTSIDE), toggle = toggleBehind(goal, camera.position, toggles);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const p = column.point((col - reach) * cell, top - low + (row + 0.5) * cell), at = pixelIndex(image, camera.project(p));
      if (at < 0) continue;
      const tint = reader.tint(at);
      // The color of a toggle right behind it says nothing about the stack.
      if (toggle?.tint !== tint || !toggle.covers(p)) grid[row * columns + col] = tint;
    }
  }

  // A red pin in a red goal is one red shape, so color alone can't separate them. The outline can: a pin is taller, and
  // narrow where an empty goal has its wide rim. ownPin: 1 for a pin, 0 for an empty goal, and 0.5 when it can't be told.
  const own = goal.kind === 'red' ? RED : goal.kind === 'blue' ? BLUE : null, between = (v, zero, one) => Math.min(Math.max((v - zero) / (one - zero), 0), 1);
  let ownPin = 0.5;
  if (own !== null) {
    const middle = awayFromZero(anchor.shift / cell) + reach;
    const width = (row, most) => { let n = 0; for (let k = -most; k <= most; k++) if (grid[row * columns + middle + k] === own) n += 1; return n * cell; };
    // Up from the goal itself to where its color ends.
    let peak = Math.trunc((low + anchor.rise - 40) / cell);
    while (peak + 2 < rows && (width(peak + 1, 2) >= 15 || width(peak + 2, 2) >= 15)) peak += 1;
    const above = (peak + 1) * cell - low - anchor.rise, wide = [4, 5, 6, 7].reduce((sum, k) => sum + width(peak - k, 18), 0) / 4;
    if (above > -10 && above < 160) ownPin = (between(wide, 74, 60) + between(above, 20 + 33 * column.tilt, 97)) / 2;
  }

  const slices = (shift, rise, lean) => {
    const out = [];
    for (let i = 0; i < SLICES; i++) {
      let e = newSlice(), sides = newSlice(), n = 0, sideCount = 0;
      const start = i * half, to = start + 0.8 * half;
      for (let z = start + 0.2 * half; z <= to + 0.01; z += cell) {
        const row = Math.trunc((z + rise + low) / cell), middle = awayFromZero((shift + lean * z) / cell) + reach;
        if (row >= 0 && row < rows) {
          for (let k = -2; k <= 2; k++) {
            if (middle + k < 0 || middle + k >= columns) continue;
            const tint = grid[row * columns + middle + k];
            if (tint !== OUTSIDE) e.seen += 1;
            count(tint, e);
          }
          for (const k of [-17, -15, -13, 13, 15, 17]) {
            if (middle + k < 0 || middle + k >= columns) continue;
            count(grid[row * columns + middle + k], sides);
            sideCount += 1;
          }
        }
        n += 5;
      }
      e = scaled(e, 1 / Math.max(n, 1)); sides = scaled(sides, 1 / Math.max(sideCount, 1));
      // Pins and cups are narrow. Color that carries on to both sides is something behind.
      e.red *= 1 - 0.8 * Math.max(0, sides.red - 0.25);
      e.blue *= 1 - 0.8 * Math.max(0, sides.blue - 0.25);
      e.yellow *= 1 - 0.8 * Math.max(0, sides.yellow - 0.25);
      e.dark *= 1 - 0.6 * Math.max(0, sides.dark - 0.25);
      out.push(e);
    }
    return out;
  };

  // Stacks lean and the place of the phone is never perfect, so try small moves and keep the best fit.
  // When the goal's body was found, only small ones.
  const start = anchored ? anchor : { shift: 0, rise: 0 };
  const spread = anchored ? 18 : 60, climb = anchored ? 20 : 32, tries = anchored ? 6 : 10;
  let bestSlices = slices(start.shift, start.rise, 0), best = decode(bestSlices), bestValue = best.gain, at = { ...start, lean: 0 };
  for (let i = 0; i <= tries; i++) {
    const a = -1 + (2 * i) / tries;
    for (const b of [-1, -0.5, 0, 0.5, 1]) {
      for (const lean of [-0.06, -0.03, 0, 0.03, 0.06]) {
        const s = slices(start.shift + a * spread, start.rise + b * climb, lean), d = decode(s);
        const value = d.gain - (a * a * 0.8 + b * b * 0.6 + Math.abs(lean) * 6);
        if (value > bestValue) { best = d; bestValue = value; bestSlices = s; at = { shift: start.shift + a * spread, rise: start.rise + b * climb, lean }; }
      }
    }
  }
  // A single pin the same color as its goal has to have the outline of one.
  if (own !== null && best.halves.length < 2 && (best.halves[0] ?? goal.kind) === goal.kind) {
    const margin = 4 * Math.abs(ownPin - 0.5) + 0.6;
    best = { ...best, halves: ownPin > 0.5 ? [goal.kind] : [], margin: best.halves.length === (ownPin > 0.5 ? 1 : 0) ? Math.min(best.margin, margin) : margin };
  }

  const is = (u, z, tint) => {
    const row = Math.trunc((z - top + low) / cell), col = awayFromZero(u / cell) + reach;
    return row >= 0 && row < rows && col >= 0 && col < columns && grid[row * columns + col] === tint ? 1 : 0;
  };
  const { halves, unsure } = checkTop(best.halves, goal, camera.position, { u: (z) => at.shift + at.lean * (z - top), rise: at.rise }, is, others);
  // A pin that isn't right above the goal is lying behind it, or a robot is holding it in front. And a cup with only the color of a toggle above it may hold a pin of that color.
  const loose = halves.length === 1 && halves[0] !== goal.kind && outlineOfPin((u, z) => is(start.shift + u, top + start.rise + z, TINT[halves[0]])) < 0.3;
  const cup = toggle && bestSlices[halves.length].dark > 0.6 && bestSlices[halves.length + 1].seen < 0.5;

  // Is the goal itself visible, or is a robot in the way?
  const body = bodyTint(id, image, camera, reader);
  const bodySeen = goal.kind === 'red' ? body.red : goal.kind === 'blue' ? body.blue : body.dark;

  let confidence = 1 - Math.exp(-best.margin / 1.6);
  const used = bestSlices.slice(0, Math.max(halves.length, 1));
  if (halves.length) {
    const fit = halves.map((h, i) => (h === 'hidden' ? 1 - Math.min(1, colorOf(used[i])) : Math.min(1, shareOf(used[i], h) / 0.6)));
    confidence *= 0.4 + (0.6 * fit.reduce((a, b) => a + b, 0)) / fit.length;
  }

  // Nothing at all right above the goal: then whatever is higher up is behind it.
  const straight = slices(start.shift, start.rise, 0), bare = own !== null && ownPin < 0.3 && straight.slice(0, 2).every((s) => s.dark + colorOf(s) - s[goal.kind] < 0.3);

  let note = null;
  // A stack that reaches the edge of the picture may go on past it.
  if (Math.min(...used.map((s) => s.seen)) < 0.5 || room < halves.length + 1) {
    note = 'Partly outside the picture'; confidence = Math.min(confidence, 0.2);
  } else if (bodySeen < 0.25) {
    note = BLOCKED; confidence = Math.min(confidence, 0.45);
  } else if (unsure || loose || cup) {
    note = BEHIND; confidence = Math.min(confidence, 0.35);
  } else if (!halves.length && !bare && Math.max(...straight.slice(1, 6).map(colorOf)) > 0.8) {
    // Pins can't float above an empty goal. Either the lowest one was missed, or this is something behind it.
    note = HARD; confidence = Math.min(confidence, 0.35);
  } else if (!halves.length && own === null) {
    // Every neutral goal starts with a pin in it, and those can't be removed (SG10).
    note = 'No pins found, but this goal starts with one'; confidence = Math.min(confidence, 0.4);
  } else if (own !== null && halves.length < 2 && (halves[0] ?? goal.kind) === goal.kind && Math.abs(ownPin - 0.5) < 0.15) {
    note = MAYBE_EMPTY; confidence = Math.min(confidence, 0.35);
  } else if (confidence < 0.66) {
    note = HARD;
  }
  return { halves, confidence, note };
}

/** How well something above a goal fits the outline of a single pin in it, up to 1. */
function outlineOfPin(has) {
  let best = -1;
  for (let shift = -15; shift <= 15; shift += 5) for (let rise = -10; rise <= 15; rise += 5) {
    let inside = 0, cells = 0, spill = 0, around = 0;
    for (let z = 12; z <= 72; z += 5) for (let u = -45; u <= 45; u += 5) {
      const beside = Math.abs(u) - 30 + z / 6, hit = has(shift + u, rise + z);
      if (beside <= -4) { inside += hit; cells += 1; } else if (beside >= 14) { spill += hit; around += 1; }
    }
    best = Math.max(best, inside / cells - spill / around - 0.004 * (Math.abs(shift) + Math.abs(rise)));
  }
  return best;
}

/** The toggle that shows up on the strip above a goal, or null. covers(p): whether it's what the phone sees right behind this point. */
function toggleBehind(goal, eye, toggles) {
  for (const q of QUADRANTS) {
    const out = outward[q], left = SIZE.toggleOut - out.x * eye.x - out.y * eye.y;
    /** The line of sight through p on its way to this wall. times: how much longer it is than up to p. along: where it ends, from the middle of the wall. */
    const toWall = (p) => {
      const x = p.x - eye.x, y = p.y - eye.y, ahead = out.x * x + out.y * y, times = left / ahead;
      return { times, along: Math.abs(out.x * (eye.y + times * y) - out.y * (eye.x + times * x)), slant: Math.hypot(x, y) / ahead };
    };
    const { times, along, slant } = toWall(goal);
    if (times < 1 || along > SIZE.toggleHalfLength + 260 * times * slant) continue;
    const covers = (p) => { const line = toWall(p); return line.along < SIZE.toggleHalfLength + 20 && Math.abs(eye.z + line.times * (p.z - eye.z) - SIZE.toggleHeight) < 50; };
    return { tint: TINT[toggles[q].color], covers };
  }
  return null;
}

// Toggles

const COLORS = ['red', 'blue', 'yellow'], [ACROSS, HALF] = [SIZE.toggleSide / Math.sqrt(3), SIZE.toggleSide / 2];
// The three edges of the bar, seen from its end: how far out and how far up from its middle.
const INNER = [-ACROSS, 0], UPPER = [ACROSS / 2, HALF], LOWER = [ACROSS / 2, -HALF];

/**
 * Looks for the bar on the wall, with the sides the phone can see from where it is, and tries all three colors it can be
 * set to. From above the field that is the side that counts. From low down outside it's the outer side, and the order of
 * the colors gives the answer.
 */
function readToggle(quadrant, image, camera, reader) {
  const out = outward[quadrant], along = { x: -out.y, y: out.x }, { data } = image, middle = SIZE.toggleOut;
  const eye = camera.position, o = eye.x * out.x + eye.y * out.y - middle, h = eye.z - SIZE.toggleHeight, far = Math.hypot(o, h);
  // Rows are lines along the bar. `up` goes from one to the next: square to the line of sight, and up in the picture.
  const up = o < 0 ? [h / far, -o / far] : [-h / far, o / far], place = ([a, b]) => a * up[0] + b * up[1];
  const point = (u, w) => { const d = middle + w * up[0]; return vec(out.x * d + along.x * u, out.y * d + along.y * u, SIZE.toggleHeight + w * up[1]); };
  const [a, b, c] = [point(-150, 0), point(150, 0), point(0, 30)].map((p) => camera.project(p));
  if (!a || !b || !c) return { color: 'yellow', confidence: 0, note: 'Outside the picture' };
  const scale = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y) / 30; // pixels for each mm

  // The sides that can be seen, from high to low in the picture.
  const sides = [
    { name: 'inside', edges: [INNER, UPPER], faces: 0.866 * (h - HALF) - 0.5 * (o - ACROSS / 2) },
    { name: 'outside', edges: [UPPER, LOWER], faces: o - ACROSS / 2 },
    { name: 'under', edges: [INNER, LOWER], faces: -0.866 * h - 0.5 * (o + ACROSS) },
  ].filter((side) => side.faces > 0).map(({ name, edges }) => {
    const [low, high] = edges.map(place).sort((x, y) => x - y);
    return { name, low, high, clear: Math.min(1, ((high - low) * scale) / 4) };
  }).filter((side) => (side.high - side.low) * scale > 0.8).sort((x, y) => y.high - x.high);
  const counts = sides.find((side) => side.name === 'inside'), direct = counts && (counts.high - counts.low) * scale >= 2;

  const step = Math.max(3, 0.5 / scale), reach = 105, rows = [];
  // The place of the phone is never perfect, so the bar may lie a little askew.
  for (const lean of [0, -0.025, 0.025]) {
    const list = [];
    for (let w = -reach; w <= reach; w += step) list.push(readRow((u) => pixelIndex(image, camera.project(point(u, w + lean * u))), data, reader));
    rows.push(list);
  }
  if (!(Math.max(...rows[0].map((row) => row.seen)) > 0.4)) return { color: 'yellow', confidence: 0, note: 'Outside the picture' };

  /** The average of some rows. Rows between two whole ones count for their part. */
  const mean = (list, from, to) => {
    const sum = { red: 0, blue: 0, yellow: 0, hidden: { red: 0, blue: 0, yellow: 0 } };
    let n = 0;
    const first = Math.max(0, Math.round((from + reach) / step)), last = Math.min(list.length - 1, Math.max(first, Math.round((to + reach) / step)));
    for (let i = first; i <= last; i++) { n += 1; for (const color of COLORS) { sum[color] += list[i][color]; sum.hidden[color] += list[i].hidden[color]; } }
    for (const color of COLORS) { sum[color] /= n || 1; sum.hidden[color] /= n || 1; }
    return sum;
  };
  const blur = 0.6 / scale, best = {};
  for (const list of rows) for (let shift = -60; shift <= 60; shift += step) {
    const parts = sides.map((side) => { const inset = Math.min(blur, (side.high - side.low) * 0.3); return mean(list, side.low + shift + inset, side.high + shift - inset); });
    const over = mean(list, sides[0].high + shift + 1.5 * blur, sides[0].high + shift + 3.5 * blur), under = mean(list, sides.at(-1).low + shift - 3.5 * blur, sides.at(-1).low + shift - 1.5 * blur);
    for (const color of COLORS) {
      const shows = toggleSides(quadrant, color);
      let sum = 0, weight = 0;
      sides.forEach(({ name, clear }, i) => {
        const own = shows[name], others = COLORS.reduce((n, other) => n + (other === own ? 0 : parts[i][other]), 0);
        sum += clear * (parts[i][own] + 0.35 * parts[i].hidden[own] - 0.9 * others); weight += clear;
      });
      // The bar ends where it should, so its color isn't there just above and below it.
      const spill = over[shows[sides[0].name]] + under[shows[sides.at(-1).name]];
      const value = sum / weight - 0.3 * spill - 0.12 * (shift / 60) ** 2;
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

/** What a line along the bar looks like: how much of it is each color. `hidden` is color that can't be told from what is behind the bar. */
function readRow(at, data, reader) {
  const steps = 53, e = newSlice(), sums = [RED, BLUE, YELLOW].map(() => [0, 0, 0, 0]);
  for (let i = 0; i < steps; i++) {
    const p = at((i / (steps - 1) - 0.5) * 2 * SIZE.toggleHalfLength * 0.86);
    if (p < 0) continue;
    const tint = reader.tint(p);
    e.seen += 1;
    count(tint, e);
    if (tint <= YELLOW) { for (let k = 0; k < 3; k++) sums[tint][k] += data[p + k]; sums[tint][3] += 1; }
  }
  // Color that carries on past an end of the toggle is the gym floor or a person behind it.
  const ends = [-1, 1].map((side) => [385, 395, 405, 415, 425, 435, 445, 455, 465, 475].map((u) => at(side * u)).filter((p) => p >= 0)), hidden = { red: 0, blue: 0, yellow: 0 };
  COLORS.forEach((color, tint) => {
    const [r, g, b, n] = sums[tint];
    if (n > 0 && ends.some((end) => end.length > 0 && end.filter((p) => reader.difference(data[p], data[p + 1], data[p + 2], r / n, g / n, b / n) < 0.3).length * 2 > end.length)) {
      hidden[color] = e[color] / steps;
      e[color] = 0;
    }
  });
  return { ...scaled(e, 1 / steps), hidden };
}

// Helpers

/** Rounds halves away from zero. Math.round sends -2.5 to -2, which would favor one side of a goal. */
const awayFromZero = (v) => Math.sign(v) * Math.round(Math.abs(v));
