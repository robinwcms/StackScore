// From most places something stands right behind a goal, and it can look like the top of the goal's stack. What can stand there
// is known: the other goals with their stacks, and the cups that are set up on the floor before each match.
import { GOALS, SIZE } from './field.js';

const HALF = SIZE.pinHalfHeight, ASIDE = 80, BY_HAND = 130; // mm. How far something may be to the side of where it should be

// Appendix A. Behind each goal at a wall there's a row of three cups with a yellow pin in the middle one, and at each corner of
// the Midfield a cup with a red and blue pin. By half, from one height to the other, in mm. People don't always put the rows right behind the goals.
const ON_THE_FLOOR = [
  ...[-600, 600].flatMap((a) => [-1700, 1700].flatMap((b) => [[a, b, 90, 0], [b, a, 0, 90]])).flatMap(([x, y, nextX, nextY]) => [
    ...[-1, 0, 1].map((side) => ({ x: x + side * nextX, y: y + side * nextY, from: 70, to: 140, half: 'hidden', aside: BY_HAND })),
    { x, y, from: 140, to: 225, half: 'yellow', aside: BY_HAND },
  ]),
  ...[[0, 605, 'red', 'blue'], [605, 0, 'red', 'blue'], [0, -605, 'blue', 'red'], [-605, 0, 'blue', 'red']].flatMap(([x, y, below, above]) => [
    { x, y, from: 0, to: 65, half: 'hidden' }, { x, y, from: 65, to: 130, half: below }, { x, y, from: 130, to: 215, half: above },
  ]),
];

/** What stands behind a goal, half by half, and where it shows up on the upright strip through the goal: { half, u, z, tall, aside }. others: the goals farther away. */
export function partsBehind(goal, eye, others) {
  const x = goal.x - eye.x, y = goal.y - eye.y, distance = Math.hypot(x, y), found = [];
  const add = (p) => {
    const ahead = ((p.x - eye.x) * x + (p.y - eye.y) * y) / distance, across = ((p.x - eye.x) * y - (p.y - eye.y) * x) / distance, scale = distance / ahead;
    if (ahead < distance + 150) return;
    const low = eye.z - (eye.z - p.from) * scale, high = eye.z - (eye.z - p.to) * scale;
    found.push({ half: p.half, u: across * scale, z: (low + high) / 2 - goal.height, tall: high - low, aside: p.aside ?? ASIDE });
  };
  ON_THE_FLOOR.forEach(add);
  for (const [id, { halves }] of Object.entries(others)) {
    const other = GOALS[id];
    // The goal itself too: a black one looks just like a cup, only taller.
    const own = other.kind === 'red' || other.kind === 'blue' ? other.kind : 'hidden', whole = Math.ceil(other.height / HALF);
    [...Array(whole).fill(own), ...halves].forEach((half, i) => {
      const from = other.height + (i - whole) * HALF;
      add({ x: other.x, y: other.y, from: Math.max(0, from), to: from + HALF, half });
    });
  }
  return found;
}

/**
 * The ones that stand where the top of a stack seems to be: from its top down, as long as each half can also be what's behind it.
 * odds(i, half): what speaks for half number i of the stack being red, blue, yellow or hidden. Above 0 it looks like it.
 */
export function behindTop({ halves, shift, rise, lean, stretch }, parts, odds) {
  const found = [];
  for (let i = halves.length - 1; i >= 0; i--) {
    const high = (i + 0.5) * HALF, near = parts.filter((p) => (p.half === halves[i] || odds(i, p.half) > 0) && Math.abs(p.u - shift - lean * high) < p.aside && Math.abs(p.z - rise - stretch * high) < 60);
    if (!near.length) break;
    found.push(...near);
  }
  return found;
}
