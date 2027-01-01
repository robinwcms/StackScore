// Reads the goals and toggles from one camera picture.
//
// They never move, so they don't have to be found. Where the phone is gives the exact strip of pixels
// above each goal, and the strip is then matched against stacks that can really be built. toggles.js and robots.js do the rest.
import { behindTop, partsBehind } from './behind.js';
import { fromLine, vec } from './camera.js';
import { BLUE, ColorReader, OUTSIDE, RED, TINT, cleared, colorOf, count, newSlice, pixelIndex, scaled } from './colors.js';
import { COST, SLICES } from './decoder.js';
import { GOALS, GOAL_IDS, QUADRANTS, SIZE, outward } from './field.js';
import { locate, makeColumn, roomAbove } from './place.js';
import { findRobots, isBehind, isWalled } from './robots.js';
import { endsOpen } from './scoring.js';
import { awayFromZero, findStack, oddsOf, slicesOf } from './stack.js';
import { CELL, COLUMNS, KINDS, MIDDLE, Strip } from './strip.js';
import { readToggle } from './toggles.js';

const BLOCKED = 'Something may be blocking this goal', NO_YELLOW = 'No yellow pin found, but this goal starts with one', HARD = 'Colors were hard to read';
const clamp = (v, least, most) => Math.min(Math.max(v, least), most);
export const MAYBE_EMPTY = 'An empty goal looks the same from here', PARTLY = 'Something covers a part of its stack', BEHIND = 'Something behind it looks like part of its stack', STEEP = 'The top hides the rest from this high up';

/**
 * picture: { width, height, data } like ImageData. camera: exactly where the phone is, from place.js.
 * Goals that aren't completely in the picture are left out. For the others, `room` is how many pin heights of clear picture there are
 * above the goal's rim. showing: how much of the goal itself can be seen, from 0 to 1. covered: a robot seems to be in front of it, so
 * its lowest pins may be hidden too.
 */
export function readField(picture, camera) {
  const image = cleared(picture, { camera }), reader = new ColorReader(image, camera), plain = image.pale ? null : new ColorReader(picture, camera), goals = {}, eye = camera.position;
  // Very bright colors turn white when the picture is taken back to normal. So a toggle is also read from the picture as it is, unless that's a screen.
  const toggle = (q) => { const [a, b] = [readToggle(q, image, camera, reader), plain && readToggle(q, picture, camera, plain)]; return b?.confidence > a.confidence ? b : a; };
  // From far to near, because a far stack can stick out above a near one.
  const distance = (id) => Math.hypot(GOALS[id].x - eye.x, GOALS[id].y - eye.y);
  const order = GOAL_IDS.slice().sort((a, b) => distance(b) - distance(a)), toggles = Object.fromEntries(QUADRANTS.map((q) => [q, toggle(q)]));
  for (const id of order) {
    const room = roomAbove(id, image, camera);
    if (room >= 0) goals[id] = { ...readGoal(id, image, camera, reader, room, goals, toggles), room };
  }
  const robots = findRobots(image, camera, reader, goals);
  // Whatever stands in front of a goal can look like its stack.
  order.forEach((id, i) => {
    if (!goals[id]) return;
    if (order.slice(i + 1).some((near) => hiddenShare(id, near, goals, camera) > 0.3)) Object.assign(goals[id], { confidence: 0, note: BLOCKED });
    else if (robots.found.some((robot) => isBehind(eye, robot, GOALS[id], 250))) Object.assign(goals[id], { note: goals[id].note ?? HARD, covered: goals[id].covered || goals[id].showing < 0.75 });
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
  const low = 220, rows = Math.trunc((low + 110 + half * SLICES) / CELL);
  const grid = new Uint8Array(rows * COLUMNS).fill(OUTSIDE), toggle = toggleBehind(goal, camera.position, toggles);
  const strip = new Strip(rows, (row, col, color) => {
    const p = column.point((col - MIDDLE) * CELL, top - low + (row + 0.5) * CELL), at = pixelIndex(image, camera.project(p));
    if (at < 0) return OUTSIDE;
    const tint = reader.tint(at);
    // The color of a toggle right behind it says nothing about the stack.
    if (toggle?.tint === tint && toggle.covers(p)) return OUTSIDE;
    reader.color(at, color);
    return grid[row * COLUMNS + col] = tint;
  });

  // A red pin in a red goal is one red shape, so color alone can't separate them. The outline can: a pin is taller, and
  // narrow where an empty goal has its wide rim. ownPin: 1 for a pin, 0 for an empty goal, and 0.5 when it can't be told.
  const own = goal.kind === 'red' ? RED : goal.kind === 'blue' ? BLUE : null, between = (v, zero, one) => clamp((v - zero) / (one - zero), 0, 1);
  let ownPin = 0.5;
  if (own !== null) {
    const middle = awayFromZero(anchor.shift / CELL) + MIDDLE;
    const width = (row, most) => { let n = 0; for (let k = -most; k <= most; k++) if (grid[row * COLUMNS + middle + k] === own) n += 1; return n * CELL; };
    // Up from the goal itself to where its color ends.
    let peak = Math.trunc((low + anchor.rise - 40) / CELL);
    while (peak + 2 < rows && (width(peak + 1, 2) >= 15 || width(peak + 2, 2) >= 15)) peak += 1;
    const above = (peak + 1) * CELL - low - anchor.rise, wide = [4, 5, 6, 7].reduce((sum, k) => sum + width(peak - k, 18), 0) / 4;
    if (above > -10 && above < 160) ownPin = (between(wide, 74, 60) + between(above, 20 + 33 * column.tilt, 97)) / 2;
  }

  const start = anchored ? anchor : { shift: 0, rise: 0 }, find = () => findStack(strip, start, low, { wide: !anchored, kind: goal.kind });
  // Something can stand right behind that looks like the top of the stack. Then look again, knowing what is there.
  const parts = partsBehind(goal, camera.position, others);
  let fit = find(), behind = [];
  const inFront = () => behindTop(fit, parts, (i, half) => oddsOf(strip, fit, i, low)?.[KINDS[half]] ?? -1).filter((part) => !behind.includes(part));
  for (let more = inFront(); more.length; more = inFront()) {
    behind = [...behind, ...more];
    strip.explain(behind, low);
    fit = find();
  }
  let best = fit;
  const slices = slicesOf(strip, fit, low), straight = slicesOf(strip, { shift: start.shift, rise: start.rise, lean: 0, stretch: 1 }, low);
  // A single pin the same color as its goal has to have the outline of one.
  if (own !== null && best.halves.length < 2 && (best.halves[0] ?? goal.kind) === goal.kind) {
    best = { ...best, halves: ownPin > 0.5 ? [goal.kind] : [], margin: Math.min(best.margin, 4 * Math.abs(ownPin - 0.5) + 0.6) };
  }
  const { halves, margin, votes } = best, tall = halves.length, used = slices.slice(0, Math.max(tall, 1));

  // When something goes on right above it, or comes after a gap, a part of the stack was missed. Pins can't float.
  strip.explain(parts, low);
  const open = endsOpen(halves); // then the clear half of that cup comes first
  const above = [0, 1, 2, 3].map((i) => oddsOf(strip, fit, tall + open + i, low)?.slice(0, open ? 5 : 4) ?? [-4]), goesOn = clamp(Math.max(...above[0]), -4, 4);
  // Bright light can make pins nearly as pale as that half, and parts of a robot look like one too. So it has to be clear, with nothing at all above it, and the pins below have to look different.
  const looksLike = (i, kind) => oddsOf(strip, fit, i, low)?.[KINDS[kind]] ?? 0;
  const pale = open && (looksLike(tall, 'clear') < 1.5 || goesOn > -1 || halves.some((half, i) => half !== 'hidden' && looksLike(i, half) - looksLike(i, 'clear') < 2));
  const [, floats, ...higher] = above.map((odds) => Math.max(...odds.slice(0, 3)));
  let confidence = 1 - Math.exp(-margin / 1.6), clear = confidence >= 0.66 && !behind.length;
  // A taller stack has more to go by. This was fitted to how often readings of real pictures are right.
  if (tall > 1) {
    const dark = Math.min(1, ...used.filter((_, i) => halves[i] === 'hidden').map((s) => s.dark)), mean = votes.reduce((sum, v) => sum + clamp(v, -3, 7), 0) / tall;
    confidence = 1 / (1 + Math.exp(5.6 - 1.4 * Math.min(margin, 4) + 0.3 * goesOn - 0.8 * dark - 0.8 * mean));
    clear = confidence >= 0.88 && !behind.length;
  }
  // A pin that isn't right above the goal is lying behind it, or a robot is holding it in front.
  let loose = false;
  if (tall === 1 && halves[0] !== goal.kind && halves[0] !== 'hidden') {
    const fits = outlineOfPin(likePin(strip, fit, low), start);
    loose = fits < 0.2 || votes[0] < 3 || Math.max(floats, ...higher) > 6;
    clear &&= fits >= 0.4 && votes[0] >= 4 && goesOn <= 1 && floats <= 1 && Math.max(...higher) <= 2.5;
  }
  // A cup with only the color of a toggle above it may hold a pin of that color.
  const cup = toggle && (open || slices[tall]?.dark > 0.6) && !(slices[tall + !open]?.seen >= 0.5);

  // Is the goal itself visible, or is a robot or the wall in the way? The stack above it may still show. But when there's no trace of
  // the goal at all, only a tall one says enough: anything shorter can be a part of the robot.
  const body = bodyTint(id, image, camera, reader);
  const showing = goal.kind === 'red' ? body.red : goal.kind === 'blue' ? body.blue : body.dark, hidden = showing < 0.25;

  // Nothing at all right above the goal: then whatever is higher up is behind it.
  const bare = own !== null && ownPin < 0.3 && straight.slice(0, 2).every((s) => s.dark + colorOf(s) - s[goal.kind] < 0.3);
  // But bright light can wash out the pins of a tall stack. Its cups still show: every second half is dark.
  const cups = Math.min(straight[0].dark, straight[2].dark) - Math.max(straight[1].dark, straight[3].dark) > 0.4;

  let note = null;
  // A stack that reaches the edge of the picture may go on past it.
  if (Math.min(...used.map((s) => s.seen)) < 0.5 || room < halves.length + 1) {
    note = 'Partly outside the picture'; confidence = Math.min(confidence, 0.2);
  } else if ((hidden && tall < (anchor.quality < 0.1 ? 5 : 1)) || (open && tall === 1 && showing < 0.6)) {
    // The dark parts of a robot can look like an empty cup too, so the goal under that has to show well.
    note = BLOCKED; confidence = Math.min(confidence, 0.45);
  } else if (tall > 1 && halves.some((half, i) => half !== 'hidden' && votes[i] < -1.5)) {
    // Where a pin should be, it looks like something else altogether. So that pin is hidden, and its color was only guessed.
    note = PARTLY;
  } else if (loose || cup) {
    note = BEHIND; confidence = Math.min(confidence, 0.35);
  } else if (pale || (!halves.length && !bare && (cups || Math.max(...straight.slice(1, 6).map(colorOf)) > 0.8))) {
    // Pins can't float above an empty goal. Either the lowest one was missed, or this is something behind it.
    note = HARD; confidence = Math.min(confidence, 0.35);
  } else if (own === null && (!tall || (tall === 1 && halves[0] !== 'yellow' && halves[0] !== 'hidden'))) {
    // Every neutral goal starts with a yellow pin in it, and that one can't be removed (SG10). So this can only be right in a practice
    // run, and then a red or blue pin needs no more proof than a yellow one.
    note = NO_YELLOW; confidence = Math.min(0.4, 1 - Math.exp(-(margin + (tall ? COST.start : 0)) / 1.6));
  } else if (own !== null && halves.length < 2 && (halves[0] ?? goal.kind) === goal.kind && Math.abs(ownPin - 0.5) < 0.15) {
    note = MAYBE_EMPTY; confidence = Math.min(confidence, 0.35);
  } else if (!clear || hidden) {
    note = HARD;
  }
  // The wall is always in the same place, and doesn't look like pins.
  const walled = isWalled(camera.position, goal.x - camera.position.x, goal.y - camera.position.y, goal.height / 2);
  return { halves, confidence, note, showing, covered: (hidden && !walled) || note === PARTLY };
}

/** How well something above a goal fits the outline of a single pin in it, up to 1. has(u, z): how much it looks like a pin there, from 0 to 1. */
function outlineOfPin(has, start) {
  let best = -1;
  for (let shift = -15; shift <= 15; shift += 5) for (let rise = -10; rise <= 15; rise += 5) {
    let inside = 0, cells = 0, spill = 0, around = 0;
    for (let z = 12; z <= 72; z += 5) for (let u = -45; u <= 45; u += 5) {
      const beside = Math.abs(u) - 30 + z / 6;
      if (beside > -4 && beside < 14) continue;
      const hit = has(start.shift + shift + u, start.rise + rise + z);
      if (beside <= -4) { inside += hit; cells += 1; } else { spill += hit; around += 1; }
    }
    best = Math.max(best, inside / cells - spill / around - 0.004 * (Math.abs(shift) + Math.abs(rise)));
  }
  return best;
}

/** For outlineOfPin: whether a place looks more like the middle of the pin, 1, or more like what's beside it, 0. A screen can wash out the colors, and this still tells them apart. */
function likePin(strip, { shift, rise }, low) {
  const row = (z) => Math.trunc((z + low) / CELL), col = (u) => awayFromZero(u / CELL) + MIDDLE, apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const pin = strip.mean(row(rise + 18), row(rise + 62), col(shift - 10), col(shift + 10)), known = new Map();
  return (u, z) => {
    const r = row(z), c = col(u), key = r * COLUMNS + c;
    if (!known.has(key)) {
      const next = col(shift + (u < shift ? -65 : 65)), here = strip.mean(r, r, c, c), beside = strip.mean(r - 1, r + 1, next - 2, next + 2);
      known.set(key, pin && here && beside ? apart(here, beside) / (apart(here, beside) + apart(here, pin) + 1e-6) : 0);
    }
    return known.get(key);
  };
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
