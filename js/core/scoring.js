// Scoring rules for V5RC Override 2026-27, from Game Manual v2.2 (SC1 to SC7).
// If VEX changes a value mid-season, change it in POINTS.
import { ZONES, goalsIn, isQuadrant } from './field.js';

export const POINTS = { alliancePinHalf: 5, ownedYellowPinHalf: 10, robotInMidfield: 8, autonomousBonus: 12, autonomousTie: 6 };

// A stack is a list of pin halves from the goal upward: 'red', 'blue', 'yellow' or 'hidden'.
// Hidden is a half covered by the opaque part of a cup, which scores nothing (SC3).
export const HALVES = ['red', 'blue', 'yellow', 'hidden'];

/** A cup on top with its clear half up and nothing in it. That half isn't in the list, because it holds no pin. */
export const endsOpen = (halves) => halves.length % 2 === 1 && halves.at(-1) === 'hidden';

/** Halves of each color in the whole game: 4 red/blue, 20 red/yellow, 20 blue/yellow, 19 yellow/yellow pins. */
export const IN_GAME = { red: 24, blue: 24, yellow: 78 };

/**
 * The functions below take a state, see stateOf() in match.js:
 *   stacks: goal id -> halves     toggles: quadrant -> 'yellow' | 'red' | 'blue'
 *   robots: { red, blue }         autonomous: 'notSet' | 'red' | 'blue' | 'tie' | 'noBonus'
 */
export const stackOf = (state, goal) => state.stacks[goal] ?? [];
export const toggleOf = (state, quadrant) => state.toggles[quadrant] ?? 'yellow';

export function countHalves(halves) {
  const count = { red: 0, blue: 0, yellow: 0 };
  for (const half of halves) if (half !== 'hidden') count[half] += 1;
  return count;
}
export const sameCount = (a, b) => {
  const x = countHalves(a), y = countHalves(b);
  return x.red === y.red && x.blue === y.blue && x.yellow === y.yellow;
};
export const countZone = (state, zone) => countHalves(goalsIn(zone).flatMap((goal) => stackOf(state, goal)));

/** False once every pin half of this color in the game is already counted. */
export const canAddColor = (state, half) => ZONES.reduce((sum, zone) => sum + countZone(state, zone)[half], 0) < IN_GAME[half];

/** Who owns the yellow halves in a zone (SC5): 'red', 'blue' or null. */
export function yellowOwner(state, zone) {
  if (isQuadrant(zone)) {
    const color = toggleOf(state, zone);
    return color === 'yellow' ? null : color;
  }
  const { red, blue } = state.robots;
  return red === blue ? null : red > blue ? 'red' : 'blue';
}

export function autonomousPoints(result, alliance) {
  if (result === 'tie') return POINTS.autonomousTie;
  return result === alliance ? POINTS.autonomousBonus : 0;
}

export function score(state, alliance) {
  const result = { alliancePins: 0, yellowPins: 0 };
  for (const zone of ZONES) {
    const count = countZone(state, zone);
    result.alliancePins += count[alliance] * POINTS.alliancePinHalf;
    if (yellowOwner(state, zone) === alliance) result.yellowPins += count.yellow * POINTS.ownedYellowPinHalf;
  }
  result.midfield = state.robots[alliance] * POINTS.robotInMidfield;
  result.autonomous = autonomousPoints(state.autonomous, alliance);
  result.total = result.alliancePins + result.yellowPins + result.midfield + result.autonomous;
  return result;
}

// Building stacks: adds and removes visible pin halves while keeping the stack physically possible.

/** Ten pins, well above what a robot can reach. */
export const TALLEST = 20;

export function adding(half, halves) {
  const top = halves.at(-1);
  let next;
  if (halves.length % 2 === 1) {
    // Either the half below is covered by its cup and this one shows through the clear side,
    // or a new cup goes over the pin on top, hiding the next pin's lower half.
    next = top === 'hidden' ? [...halves, half] : [...halves, 'hidden', half];
  } else if (top === half && half !== 'yellow') {
    // This would be the other half of the same pin, and no pin is red/red or blue/blue.
    next = [...halves, 'hidden', half];
  } else {
    next = [...halves, half];
  }
  return next.length <= TALLEST ? next : null;
}

/** Takes off the highest half of this color. */
export function removing(half, halves) {
  const index = half === 'hidden' ? -1 : halves.lastIndexOf(half);
  if (index < 0) return null;
  if (halves.slice(index + 1).every((h) => h === 'hidden')) {
    const next = halves.slice(0, index);
    while (next.at(-1) === 'hidden') next.pop();
    return next;
  }
  // Something visible sat above it, so close the gap.
  return halves.filter((h, i) => i !== index && h !== 'hidden').reduce((stack, h) => adding(h, stack) ?? stack, []);
}

/**
 * Pins only come as red/blue, red/yellow, blue/yellow and yellow/yellow, and each cup has exactly
 * one opaque half. That makes many stacks impossible. Returns what is wrong, or null.
 */
export function stackProblem(halves) {
  // Pin n (n >= 1) covers positions 2n-1 and 2n.
  for (let i = 1; i + 1 < halves.length; i += 2) {
    if (halves[i] === halves[i + 1] && (halves[i] === 'red' || halves[i] === 'blue')) return `No pin is ${halves[i]} on both halves.`;
  }
  // Cup n covers positions 2n and 2n+1.
  for (let i = 0; i + 1 < halves.length; i += 2) {
    const a = halves[i] === 'hidden', b = halves[i + 1] === 'hidden';
    if (a && b) return 'A cup only hides one of the two halves inside it.';
    if (!a && !b) return 'One of the two halves inside each cup should be hidden.';
  }
  return null;
}
