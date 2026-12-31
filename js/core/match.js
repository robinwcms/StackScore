// One match: the app's own copy of the field, plus what only a person can say. The score always comes
// from here, never straight from the camera, so nothing is counted twice and whatever is out of view
// keeps its last value. Every function returns a new match and leaves the old one alone.
import { GOALS, GOAL_IDS, QUADRANTS, goalsIn, isQuadrant } from './field.js';
import { adding, canAddColor, removing, sameCount, stackOf, toggleOf } from './scoring.js';

/** How many matching looks in a row it takes to believe something. Losing pins takes more, because a robot in the way looks the same. */
export const LOOKS = { first: 4, more: 4, fewer: 8 };
/** How many looks to wait before saying what is in the way. */
const PATIENCE = 8;

// Goals and toggles are kept the same way, as "spots".
// value: what the score uses, or null while nobody has seen it. seenAt: when the camera last had a clear look.
// next: a different value that is being confirmed. check: why a person should look, or null.
// waits: what keeps the camera from reading it the first time, and for how many looks.
// handling: what a person has done with the value. The camera only changes it while it's 'untouched' or 'approved'.
//   approved  Someone said it's right.
//   edited    Someone entered it.
//   held      The other goal in this quadrant was counted by hand. Someone may have counted the whole
//             quadrant there, so the camera leaves this goal alone, but nobody has checked it.
const blank = { value: null, seenAt: null, next: null, check: null, handling: 'untouched', waits: null };

export const newMatch = () => ({
  goals: Object.fromEntries(GOAL_IDS.map((id) => [id, blank])),
  toggles: Object.fromEntries(QUADRANTS.map((q) => [q, blank])),
  robots: { red: 0, blue: 0 },
  robotsEntered: false,
  autonomous: 'notSet', // 'notSet' | 'red' | 'blue' | 'tie' | 'noBonus'
  // Autonomous Win Points count toward rankings, not toward the match score.
  winPoint: { red: false, blue: false },
});

/** What score() and the drawings need. Spots nobody has seen yet count as empty. */
export function stateOf({ goals, toggles, robots, autonomous, winPoint }) {
  const known = (spots) => Object.fromEntries(Object.entries(spots).filter(([, s]) => s.value !== null).map(([id, s]) => [id, s.value]));
  return { stacks: known(goals), toggles: known(toggles), robots, autonomous, winPoint };
}

const spotsOf = ({ goals, toggles }) => [...Object.values(goals), ...Object.values(toggles)];
/** How many of the 13 goals and toggles have a value. */
export const seenCount = (match) => spotsOf(match).filter((spot) => spot.value !== null).length;
export const cameraWasUsed = (match) => spotsOf(match).some((spot) => spot.seenAt !== null);

// What the camera sees

const pins = (halves) => halves.filter((h) => h !== 'hidden').length;
// What the reader says, see readGoal() and readToggle() in analyzer.js.
const BLOCKED = 'Something may be blocking this goal', NO_PINS = 'No pins found, but this goal starts with one', HARD = 'Colors were hard to read', OUTSIDE = 'Seen from outside the wall';
const MAYBE_EMPTY = 'An empty goal looks the same from this high up';

/**
 * Adds one look. reading: { goals, toggles } from readField().
 * practice: black goals can be empty. In a match they always hold at least one pin (SG10).
 */
export function addLook(match, reading, now, practice = false) {
  const goals = { ...match.goals }, toggles = { ...match.toggles };
  for (const id of GOAL_IDS) if (reading.goals[id]) goals[id] = lookAtGoal(goals[id], reading.goals[id], now, practice);
  for (const q of QUADRANTS) if (reading.toggles[q]) toggles[q] = lookAtToggle(toggles[q], reading.toggles[q], now);
  return { ...match, goals, toggles };
}

/** Someone who points the phone at a goal and sees nothing happen should hear why. */
function waitFor(spot, reason) {
  if (spot.value !== null) return spot;
  const times = spot.waits?.reason === reason ? spot.waits.times + 1 : 1;
  return { ...spot, waits: { reason, times }, check: times >= PATIENCE ? reason : spot.check };
}

const byHand = (spot) => spot.handling === 'edited' || spot.handling === 'held';

function lookAtGoal(spot, { halves, confidence, note, room }, now, practice) {
  // Either empty or one pin of the goal's own color. That can't change anything, but whoever is waiting for this goal can do something about it.
  if (note === MAYBE_EMPTY) {
    const expected = spot.value !== null && (!spot.value.length || sameCount(halves, spot.value));
    return expected || byHand(spot) ? spot : { ...spot, check: 'Look at it from farther away' };
  }
  if (note === BLOCKED) return waitFor(spot, 'Something is in front of it');
  // Unreadable says nothing about the goal. Keep what we had.
  if (confidence < 0.4 || !(note === null || note === HARD || (practice && note === NO_PINS))) return spot;
  const old = spot.value, fewer = old !== null && pins(halves) < pins(old);
  // The top has to be in the picture too. A stack cut off by the edge looks like a shorter one, and up to two halves
  // in a row can be hidden inside cups, so only three clear ones show that nothing comes after them.
  if (room < Math.max(halves.length + 3, fewer ? old.length + 1 : 0)) return waitFor(spot, 'Show the top of its stack');
  // A whole stack gone at once is far more often a robot in front of the goal.
  if (fewer && !halves.length && pins(old) > 1) return { ...spot, next: null, check: 'The stack seems to be gone' };
  return settle(spot, halves, sameCount, old === null ? LOOKS.first : fewer ? LOOKS.fewer : LOOKS.more, now);
}

function lookAtToggle(spot, { color, confidence, note }, now) {
  if (confidence < 0.5 || (note !== null && note !== OUTSIDE)) return spot;
  return settle(spot, color, (a, b) => a === b, spot.value === null ? LOOKS.first : LOOKS.more, now);
}

function settle(spot, value, same, needed, now) {
  if (spot.value !== null && same(value, spot.value)) return { ...spot, seenAt: now, next: null, check: null };
  // What a person entered stays. The app only says that it sees something else.
  if (byHand(spot)) return { ...spot, check: 'The camera shows something different' };
  const times = spot.next && same(value, spot.next.value) ? spot.next.times + 1 : 1;
  if (times < needed) return { ...spot, next: { value, times } };
  return { ...blank, value, seenAt: now };
}

/** 'unseen' | 'check' | 'old' | 'fresh', for how a spot is drawn while the camera is on. */
export function spotStatus(spot, now, stale = 20_000) {
  if (spot.value === null) return 'unseen';
  if (spot.check) return 'check';
  return byHand(spot) || now - spot.seenAt <= stale ? 'fresh' : 'old';
}

const change = (match, kind, id, spot) => ({ ...match, [kind]: { ...match[kind], [id]: spot } });

/** Forgets a spot, so the next clear looks fill it in again. kind: 'goals' or 'toggles'. */
export const lookAgain = (match, kind, id) => change(match, kind, id, blank);

/** For switching from practice to a match, where a black goal always holds a pin: looks again at the ones the camera called empty. */
export const forMatch = (match) => GOAL_IDS.reduce((next, id) => {
  const { value, handling } = match.goals[id], black = GOALS[id].kind === 'neutral' || GOALS[id].kind === 'center';
  return black && value?.length === 0 && handling !== 'edited' ? lookAgain(next, 'goals', id) : next;
}, match);

// Changes by hand

const enter = (match, kind, id, value) => change(match, kind, id, { ...match[kind][id], value, next: null, check: null, handling: 'edited' });
export const setStack = (match, halves, id) => enter(match, 'goals', id, halves);
export const setToggle = (match, color, quadrant) => enter(match, 'toggles', quadrant, color);

export function canAdd(match, half, id) {
  const state = stateOf(match);
  return canAddColor(state, half) && adding(half, stackOf(state, id)) !== null;
}

/** The + button puts a pin half on top of the chosen goal's stack. */
export function addPin(match, half, id) {
  return canAdd(match, half, id) ? countOn(match, adding(half, stackOf(stateOf(match), id)), id) : match;
}

/** The − button takes one off the chosen goal, or off its neighbor if the chosen one has none. */
export function removePin(match, half, id) {
  for (const candidate of [id, ...goalsIn(GOALS[id].zone).filter((g) => g !== id)]) {
    const next = removing(half, stackOf(stateOf(match), candidate));
    if (next) return countOn(match, next, candidate);
  }
  return match;
}

/**
 * Only the goal that changed has been checked, but the camera leaves the whole zone alone from then on.
 * Otherwise pins counted on one goal could be counted again when the camera sees the other.
 */
function countOn(match, halves, id) {
  let next = setStack(match, halves, id);
  for (const other of goalsIn(GOALS[id].zone)) {
    if (!byHand(next.goals[other])) next = change(next, 'goals', other, { ...next.goals[other], next: null, handling: 'held' });
  }
  return next;
}

/** The camera can still change something that was approved, if the field changes. What was counted by hand stays that way. */
const approve = (match, kind, id, empty) => {
  const spot = match[kind][id];
  return change(match, kind, id, { ...spot, value: spot.value ?? empty, next: null, check: null, handling: byHand(spot) ? 'edited' : 'approved' });
};
/** Someone checked that the toggle is the color shown, fully seated and not touching a robot. */
export const approveToggle = (match, quadrant) => approve(match, 'toggles', quadrant, 'yellow');
/** "Looks right": accepts everything in a zone. */
export function approveZone(match, zone) {
  const next = goalsIn(zone).reduce((all, id) => approve(all, 'goals', id, []), match);
  return isQuadrant(zone) ? approveToggle(next, zone) : next;
}

export const setRobots = (match, count, alliance) => ({
  ...match, robotsEntered: true, robots: { ...match.robots, [alliance]: Math.min(Math.max(count, 0), 2) },
});

// What still needs a person

const isChecked = (spot) => spot.handling === 'approved' || spot.handling === 'edited';
/** Someone who counts everything by hand doesn't have to hear that the camera saw nothing. */
const needsLook = (match, spot) => spot.check !== null || (spot.value === null && cameraWasUsed(match));

/**
 * A toggle that touches a robot or isn't fully seated counts as yellow (SC4). The camera sees the
 * color but not that, so a red or blue one always needs a yes from a person.
 */
export const needsSeatCheck = (match, quadrant) => {
  const spot = match.toggles[quadrant];
  return spot.seenAt !== null && !isChecked(spot) && toggleOf(stateOf(match), quadrant) !== 'yellow';
};

/** Why a person should look at a goal or toggle, in plain words, or null. */
export function reasonToLook(match, kind, id) {
  const spot = match[kind][id];
  return needsLook(match, spot) ? spot.check ?? 'The camera never had a clear look' : null;
}

export const goalsToCheck = (match) => GOAL_IDS.filter((id) => needsLook(match, match.goals[id]));
export const togglesToCheck = (match) => QUADRANTS.filter((q) => needsLook(match, match.toggles[q]) || needsSeatCheck(match, q));
export const zoneNeedsLook = (match, zone) => goalsToCheck(match).some((id) => GOALS[id].zone === zone) || togglesToCheck(match).includes(zone);

/** What still has to be answered before the score can be trusted, in plain words. */
export function openItems(match) {
  const items = [], goals = goalsToCheck(match).length, toggles = togglesToCheck(match).length;
  if (goals) items.push(goals === 1 ? '1 goal to check' : `${goals} goals to check`);
  if (toggles) items.push(toggles === 1 ? '1 toggle to check' : `${toggles} toggles to check`);
  if (!match.robotsEntered) items.push('midfield robots not entered');
  if (match.autonomous === 'notSet') items.push('autonomous bonus not set');
  return items;
}
