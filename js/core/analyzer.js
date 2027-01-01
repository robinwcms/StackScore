// Reads the goals and toggles from one camera picture.
//
// They never move, so they don't have to be found. Where the phone is gives the exact strip of pixels
// above each goal, and the strip is then matched against stacks that can really be built. toggles.js and robots.js do the rest.
import { checkTop } from './behind.js';
import { fromLine, vec } from './camera.js';
import { BLUE, ColorReader, OUTSIDE, RED, TINT, colorOf, count, newSlice, pixelIndex, scaled, shareOf } from './colors.js';
import { SLICES, decode } from './decoder.js';
import { GOALS, GOAL_IDS, QUADRANTS, SIZE, outward } from './field.js';
import { locate, makeColumn, roomAbove } from './place.js';
import { findRobots, isBehind } from './robots.js';
import { Strip } from './strip.js';
import { readToggle } from './toggles.js';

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
  const grid = new Uint8Array(rows * columns).fill(OUTSIDE), strip = new Strip(rows, columns), toggle = toggleBehind(goal, camera.position, toggles);
  for (let row = 0; row < rows; row++) strip.fill(row, (col, color) => {
    const p = column.point((col - reach) * cell, top - low + (row + 0.5) * cell), at = pixelIndex(image, camera.project(p));
    if (at < 0) return OUTSIDE;
    const tint = reader.tint(at);
    // The color of a toggle right behind it says nothing about the stack.
    if (toggle?.tint === tint && toggle.covers(p)) return OUTSIDE;
    reader.color(at, color);
    return grid[row * columns + col] = tint;
  });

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

  const slices = (shift, rise, lean, stretch) => Array.from({ length: SLICES }, (_, i) => {
    // The middle 60% of the half's height.
    const row = Math.trunc(((i + 0.2) * half * stretch + rise + low) / cell);
    return strip.half(row, row + 9, awayFromZero((shift + lean * (i + 0.5) * half) / cell) + reach);
  });

  // Stacks lean and the place of the phone is never perfect, so try small moves and keep the best fit.
  // When the goal's body was found, only small ones.
  const start = anchored ? anchor : { shift: 0, rise: 0 };
  const spread = anchored ? 18 : 60, climb = anchored ? 20 : 32, tries = anchored ? 6 : 10;
  const attempt = (move) => {
    const shift = start.shift + move.side * spread, rise = start.rise + move.up * climb, found = slices(shift, rise, move.lean, move.stretch), read = decode(found);
    const value = read.gain - (move.side ** 2 * 0.8 + move.up ** 2 * 0.6 + Math.abs(move.lean) * 6 + ((move.stretch - 1) / 0.06) ** 2);
    return { move, value, read, slices: found, shift, rise };
  };
  const first = attempt({ side: 0, up: 0, lean: 0, stretch: 1 }), moves = [first];
  for (let i = 0; i <= tries; i++) for (const up of [-1, -0.5, 0, 0.5, 1]) for (const lean of [-0.06, -0.03, 0, 0.03, 0.06]) moves.push(attempt({ side: -1 + (2 * i) / tries, up, lean, stretch: 1 }));
  // Then closer around the best few, with a stack that leans more or is a bit taller or shorter too.
  const closer = moves.sort((a, b) => b.value - a.value).slice(0, 3).map((from) => {
    for (const steps of [{ stretch: 0.06, lean: 0.04, side: 0.33, up: 0.35 }, { stretch: 0.03, lean: 0.02, side: 0.17, up: 0.2 }, { stretch: 0.02, lean: 0.01, side: 0.1, up: 0.12 }]) {
      for (const name in steps) for (const step of [-steps[name], steps[name]]) {
        const next = attempt({ ...from.move, [name]: from.move[name] + step });
        if (next.value > from.value + 1e-9) from = next;
      }
    }
    return from;
  });
  const fit = closer.reduce((a, b) => (b.value > a.value ? b : a)), { lean, stretch } = fit.move;
  let best = fit.read;
  // A single pin the same color as its goal has to have the outline of one.
  if (own !== null && best.halves.length < 2 && (best.halves[0] ?? goal.kind) === goal.kind) {
    const margin = 4 * Math.abs(ownPin - 0.5) + 0.6;
    best = { ...best, halves: ownPin > 0.5 ? [goal.kind] : [], margin: best.halves.length === (ownPin > 0.5 ? 1 : 0) ? Math.min(best.margin, margin) : margin };
  }

  const is = (u, z, tint) => {
    const row = Math.trunc((z - top + low) / cell), col = awayFromZero(u / cell) + reach;
    return row >= 0 && row < rows && col >= 0 && col < columns && grid[row * columns + col] === tint ? 1 : 0;
  };
  const { halves, unsure } = checkTop(best.halves, goal, camera.position, { u: (z) => fit.shift + lean * (z - top), rise: fit.rise + (best.halves.length - 1) * half * (stretch - 1) }, is, others);
  // A pin that isn't right above the goal is lying behind it, or a robot is holding it in front. The same goes for a pin on top whose cup
  // hardly looks dark. And a cup with only the color of a toggle above it may hold a pin of that color.
  const loose = halves.length === 1
    ? halves[0] !== goal.kind && outlineOfPin((u, z) => is(start.shift + u, top + start.rise + z, TINT[halves[0]])) < 0.3
    : halves.length > 1 && halves.at(-1) !== 'hidden' && halves.at(-2) === 'hidden' && fit.slices[halves.length - 2].dark < 0.45;
  const cup = toggle && fit.slices[halves.length].dark > 0.6 && fit.slices[halves.length + 1].seen < 0.5;

  // Is the goal itself visible, or is a robot in the way?
  const body = bodyTint(id, image, camera, reader);
  const bodySeen = goal.kind === 'red' ? body.red : goal.kind === 'blue' ? body.blue : body.dark;

  let confidence = 1 - Math.exp(-best.margin / 1.6);
  const used = fit.slices.slice(0, Math.max(halves.length, 1));
  if (halves.length) {
    const clear = halves.map((h, i) => (h === 'hidden' ? 1 - Math.min(1, colorOf(used[i])) : Math.min(1, shareOf(used[i], h) / 0.6)));
    confidence *= 0.4 + (0.6 * clear.reduce((a, b) => a + b, 0)) / clear.length;
  }

  // Nothing at all right above the goal: then whatever is higher up is behind it.
  const straight = first.slices, bare = own !== null && ownPin < 0.3 && straight.slice(0, 2).every((s) => s.dark + colorOf(s) - s[goal.kind] < 0.3);
  // But bright light can wash out the pins of a tall stack. Its cups still show: every second half is dark.
  const cups = Math.min(straight[0].dark, straight[2].dark) - Math.max(straight[1].dark, straight[3].dark) > 0.4;

  let note = null;
  // A stack that reaches the edge of the picture may go on past it.
  if (Math.min(...used.map((s) => s.seen)) < 0.5 || room < halves.length + 1) {
    note = 'Partly outside the picture'; confidence = Math.min(confidence, 0.2);
  } else if (bodySeen < 0.25) {
    note = BLOCKED; confidence = Math.min(confidence, 0.45);
  } else if (unsure || loose || cup) {
    note = BEHIND; confidence = Math.min(confidence, 0.35);
  } else if (!halves.length && !bare && (cups || Math.max(...straight.slice(1, 6).map(colorOf)) > 0.8)) {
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

// Helpers

/** Rounds halves away from zero. Math.round sends -2.5 to -2, which would favor one side of a goal. */
const awayFromZero = (v) => Math.sign(v) * Math.round(Math.abs(v));
