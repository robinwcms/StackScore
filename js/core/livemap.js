// The app's own copy of the field: the last clear look at each goal and roller. The score always
// comes from this copy, never straight from the camera, so nothing is counted twice and whatever
// is out of view keeps its last value. Every function returns a new map and leaves the old one alone.
import { GOALS, GOAL_IDS, QUADRANTS } from './field.js';
import { newState, sameCount } from './scoring.js';

/** How many matching looks in a row it takes to believe something. Losing pins takes more, because a robot in the way looks the same. */
export const LOOKS = { first: 4, more: 4, fewer: 8 };

// value: what the score uses. seenAt: time of the last clear look at it.
// next: a different value that is being confirmed. check: why a person should look, or null.
const blank = { value: null, seenAt: null, next: null, check: null, handling: 'untouched' };

export const newMap = () => ({
  goals: Object.fromEntries(GOAL_IDS.map((id) => [id, blank])),
  rollers: Object.fromEntries(QUADRANTS.map((q) => [q, blank])),
});

const pins = (halves) => halves.filter((h) => h !== 'hidden').length;
// What the reader says, see readGoal() and readToggle() in analyzer.js.
const NO_PINS = 'No pins found, but this goal starts with one', HARD = 'Colors were hard to read', OUTSIDE = 'Seen from outside the wall';
const MAYBE_EMPTY = 'An empty goal looks the same from this high up';

/**
 * Adds one look. reading: { goals, toggles } from the reader. Each goal also needs `room`: how many
 * pin heights of clear picture there are above its rim, or -1 when the goal isn't completely in the picture.
 * practice: black goals can be empty. In a match they always hold at least one pin (SG10).
 */
export function addLook(map, reading, now, practice = false) {
  const goals = { ...map.goals }, rollers = { ...map.rollers };
  for (const id of GOAL_IDS) if (reading.goals[id]) goals[id] = lookAtGoal(goals[id], reading.goals[id], now, practice);
  for (const q of QUADRANTS) if (reading.toggles[q]) rollers[q] = lookAtRoller(rollers[q], reading.toggles[q], now);
  return { goals, rollers };
}

function lookAtGoal(spot, { halves, confidence, note, room }, now, practice) {
  // Either empty or one pin of the goal's own color. That can't change anything, but whoever is waiting for this goal can do something about it.
  if (note === MAYBE_EMPTY) {
    const expected = spot.value !== null && (!spot.value.length || sameCount(halves, spot.value));
    return expected || spot.handling === 'edited' ? spot : { ...spot, check: 'Look at it from farther away' };
  }
  // Out of view, blocked or unreadable says nothing about the goal. Keep what we had.
  if (room < 0 || confidence < 0.4 || !(note === null || note === HARD || (practice && note === NO_PINS))) return spot;
  const old = spot.value, fewer = old !== null && pins(halves) < pins(old);
  // The top has to be in the picture too. A stack cut off by the edge looks like a shorter one.
  if (room < Math.max(halves.length, fewer ? old.length : 0) + 1) return spot;
  // A whole stack gone at once is far more often a robot in front of the goal.
  if (fewer && !halves.length && pins(old) > 1) return { ...spot, next: null, check: 'The stack seems to be gone' };
  return settle(spot, halves, sameCount, old === null ? LOOKS.first : fewer ? LOOKS.fewer : LOOKS.more, now);
}

function lookAtRoller(spot, { color, confidence, note }, now) {
  if (confidence < 0.5 || (note !== null && note !== OUTSIDE)) return spot;
  return settle(spot, color, (a, b) => a === b, spot.value === null ? LOOKS.first : LOOKS.more, now);
}

function settle(spot, value, same, needed, now) {
  if (spot.value !== null && same(value, spot.value)) return { ...spot, seenAt: now, next: null, check: null };
  // What a person entered stays. The app only says that it sees something else.
  if (spot.handling === 'edited') return { ...spot, check: 'The camera shows something different' };
  const times = spot.next && same(value, spot.next.value) ? spot.next.times + 1 : 1;
  if (times < needed) return { ...spot, next: { value, times } };
  return { ...spot, value, seenAt: now, next: null, check: null };
}

/** The map as a state that score() understands. Spots nobody has seen yet count as empty. */
export function mapState(map, rest = newState()) {
  const known = (spots) => Object.fromEntries(Object.entries(spots).filter(([, s]) => s.value !== null).map(([id, s]) => [id, s.value]));
  return { ...rest, stacks: known(map.goals), toggles: known(map.rollers) };
}

/** The map as a reading the score sheet already understands, for the end of the match: applyPhoto(card, mapReading(map), 0). */
export function mapReading(map) {
  const doubt = ({ value, check }) => ({ confidence: value === null ? 0 : check ? 0.5 : 1, note: value === null ? 'The camera never got a clear look' : check, crop: null });
  return {
    goals: Object.fromEntries(Object.entries(map.goals).map(([id, spot]) => [id, { halves: spot.value ?? [], ...doubt(spot) }])),
    toggles: Object.fromEntries(Object.entries(map.rollers).map(([q, spot]) => [q, { color: spot.value ?? 'yellow', ...doubt(spot) }])),
  };
}

/** 'unseen' | 'check' | 'old' | 'fresh', for how the spot is drawn. */
export const spotStatus = (spot, now, stale = 20_000) =>
  spot.value === null ? 'unseen' : spot.check ? 'check' : now - spot.seenAt > stale ? 'old' : 'fresh';

/** A person's correction. It stays until they change it again. */
export const setSpot = (map, kind, id, value, now) => ({
  ...map, [kind]: { ...map[kind], [id]: { value, seenAt: now, next: null, check: null, handling: 'edited' } },
});

/** Forgets a spot, so the next clear looks fill it in again. */
export const lookAgain = (map, kind, id) => ({ ...map, [kind]: { ...map[kind], [id]: blank } });

/** For switching from practice to a match, where a black goal always holds a pin: looks again at the ones the camera called empty. */
export const forMatch = (map) => GOAL_IDS.reduce((next, id) => {
  const { value, handling } = map.goals[id], black = GOALS[id].kind === 'neutral' || GOALS[id].kind === 'center';
  return black && value?.length === 0 && handling !== 'edited' ? lookAgain(next, 'goals', id) : next;
}, map);

/** How many of the 13 spots have a value. */
export const seenCount = (map) => [...Object.values(map.goals), ...Object.values(map.rollers)].filter((spot) => spot.value !== null).length;
