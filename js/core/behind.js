// From most places something stands right behind a goal, and it can look like the top of the goal's stack. What can stand there
// is known: the other goals with their stacks, and the cups that are set up on the floor before each match.
import { BLUE, DARK, RED, TINT, YELLOW } from './colors.js';
import { GOALS, SIZE } from './field.js';

const HALF = SIZE.pinHalfHeight, SEAT = 23; // a pin sits this deep in the cup below it

// Appendix A. Behind each goal at a wall there's a row of three cups with a yellow pin in the middle one, and at each corner of
// the Midfield a cup with a red or blue pin. z: how high the pin and its cup meet. next: from one cup of a row to the next.
const CUPS = [
  ...[-600, 600].flatMap((a) => [-1700, 1700].flatMap((b) => [{ x: a, y: b, next: [90, 0] }, { x: b, y: a, next: [0, 90] }])).map((cup) => ({ ...cup, z: 140, tint: YELLOW })),
  ...[[0, 605, BLUE], [605, 0, BLUE], [0, -605, RED], [-605, 0, RED]].map(([x, y, tint]) => ({ x, y, z: 130, tint })),
];

/** Pins that stand behind a goal, and where they show up on the upright strip through it. */
function pinsBehind(goal, eye, others) {
  const x = goal.x - eye.x, y = goal.y - eye.y, distance = Math.hypot(x, y), found = [];
  const onStrip = (px, py, z) => {
    const ahead = ((px - eye.x) * x + (py - eye.y) * y) / distance, across = ((px - eye.x) * y - (py - eye.y) * x) / distance, scale = distance / ahead;
    return ahead > distance + 150 ? { u: across * scale, z: eye.z - (eye.z - z) * scale } : null;
  };
  const add = (p, z, tint, next) => {
    const at = onStrip(p.x, p.y, z);
    if (!at) return;
    const beside = next ? [-1, 1].map((side) => onStrip(p.x + side * next[0], p.y + side * next[1], z)).filter((q) => q).map((q) => ({ u: q.u - at.u, z: q.z - at.z })) : [];
    found.push({ ...at, tint, beside });
  };
  for (const cup of CUPS) add(cup, cup.z, cup.tint, cup.next);
  for (const [id, { halves }] of Object.entries(others)) {
    const other = GOALS[id];
    // A black goal looks just like a cup.
    if (other.kind === 'neutral' || other.kind === 'center') add(other, other.height, YELLOW);
    halves.forEach((half, i) => { if (half !== 'hidden' && halves[i - 1] === 'hidden') add(other, other.height + i * HALF - SEAT, TINT[half]); });
  }
  return found;
}

/**
 * Checks the top of a stack against what stands behind it.
 * line: where the stack is on its strip. is(u, z, tint): whether the strip has that color there. others: the goals farther away.
 * Returns the stack without what isn't part of it, and whether that can't be told from here.
 */
export function checkTop(halves, goal, eye, line, is, others) {
  const pins = halves.length > 2 ? pinsBehind(goal, eye, others) : [];
  /** Whether the cup and the pin in it that end `n` halves up belong to the stack: 'yes', 'no', or 'maybe'. */
  const belongs = (n) => {
    const from = goal.height + (n - 2) * HALF, tint = TINT[halves[n - 1]], z = from + HALF - SEAT;
    const near = pins.filter((pin) => pin.tint === tint && Math.abs(pin.u - line.u(z)) < 90 && Math.abs(pin.z - z - line.rise) < 45);
    if (!near.length) return 'yes';
    const off = placeOfTop(from, tint, line, is);
    // Cups and pins of one stack are always in line, with a little play.
    if (off.rise > 22 || Math.abs(off.u) > 30) return 'no';
    const inLine = Math.max(Math.abs(off.u), Math.abs(off.rise)) <= 10;
    return inLine && near.every((pin) => Math.abs(pin.z - z - line.rise) > 20 && !pin.beside.some((next) => isCup(from, line, is, off.u + next.u, off.rise + next.z))) ? 'yes' : 'maybe';
  };
  while (halves.length > 2 && halves.at(-2) === 'hidden') {
    const answer = belongs(halves.length);
    if (answer === 'maybe') return { halves, unsure: true };
    if (answer === 'yes') break;
    halves = halves.slice(0, -2);
  }
  // A pin that a robot is holding can show up right above one of those behind the goal, and then only the lower one gives it away.
  return { halves, unsure: halves.length === 5 && halves[1] === 'hidden' && belongs(3) !== 'yes' };
}

const range = (from, to, step = 5) => Array.from({ length: Math.floor((to - from) / step + 1e-6) + 1 }, (_, i) => from + i * step);

/** Slides the outline of a cup with a pin in it around the top of the stack, and returns where it fits best, in mm. */
function placeOfTop(from, tint, line, is) {
  const rows = [
    ...range(12, HALF - 27).map((z) => ({ z, color: DARK, wide: 20 })),
    ...range(HALF - 15, 2 * HALF - 17).map((z) => ({ z, color: tint, wide: z < HALF ? 25 : 15 })),
  ];
  let best = { value: -Infinity };
  for (const rise of range(-45, 45)) for (const u of range(-40, 40)) {
    const hits = { [DARK]: 0, [tint]: 0 }, all = { [DARK]: 0, [tint]: 0 };
    let spill = 0, around = 0;
    const outside = (a, z, color) => { spill += is(a, z, color); around += 1; };
    for (const { z, color, wide } of rows) {
      const middle = line.u(from + z) + u, at = from + z + line.rise + rise;
      for (let a = -wide; a <= wide; a += 5) { hits[color] += is(middle + a, at, color); all[color] += 1; }
      for (const a of [-50, -45, 45, 50]) outside(middle + a, at, color);
    }
    for (const z of range(2 * HALF + 12, 2 * HALF + 27)) for (let a = -10; a <= 10; a += 5) outside(line.u(from + z) + u + a, from + z + line.rise + rise, tint);
    const value = hits[DARK] / all[DARK] + hits[tint] / all[tint] - (0.7 * spill) / around - 0.002 * (Math.abs(u) + Math.abs(rise));
    if (value > best.value) best = { value, u, rise };
  }
  return best;
}

function isCup(from, line, is, u, rise) {
  let hits = 0, all = 0;
  for (const z of range(15, HALF - 30)) for (let a = -15; a <= 15; a += 5) { hits += is(line.u(from + z) + u + a, from + z + line.rise + rise, DARK); all += 1; }
  return hits / all > 0.8;
}
