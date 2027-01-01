// One match: the app's own copy of the field, plus what only a person can say. The score always comes
// from here, never straight from the camera, so nothing is counted twice and whatever is out of view
// keeps its last value. Every function returns a new match and leaves the old one alone.
import { GOALS, GOAL_IDS, QUADRANTS, goalsIn, isQuadrant } from './field.js';
import { alliancesOf, followRobots, inMidfield, isSure } from './robots.js';
import { adding, canAddColor, removing, sameCount, stackOf, stackProblem, toggleOf } from './scoring.js';

/** How many matching looks in a row it takes to believe something. Losing pins takes more, because a robot in the way looks the same. Robots drive through the Midfield all the time. */
export const LOOKS = { first: 4, more: 4, fewer: 8, robots: 6 };
/** How many looks to wait before saying what is in the way. */
const PATIENCE = 8;

// Goals and toggles are kept the same way, as "spots".
// value: what the score uses, or null while nobody has seen it. seenAt: when the camera last had a clear look.
// next: a different value that is being confirmed. check: why a person should look, or null.
// waits: what keeps the camera from reading it the first time, and for how many looks.
// blind: whenever the camera saw this stack, a robot covered the goal. So its lowest pins may be wrong.
// handling: what a person has done with the value. The camera only changes it while it's 'untouched' or 'approved'.
//   approved  Someone said it's right.
//   edited    Someone entered it.
//   held      The other goal in this quadrant was counted by hand. Someone may have counted the whole
//             quadrant there, so the camera leaves this goal alone, but nobody has checked it.
const blank = { value: null, seenAt: null, next: null, check: null, handling: 'untouched', waits: null, blind: false };

export const newMatch = () => ({
  goals: Object.fromEntries(GOAL_IDS.map((id) => [id, blank])),
  toggles: Object.fromEntries(QUADRANTS.map((q) => [q, blank])),
  // How many robots are in the Midfield. The camera counts an alliance's robots until a person enters them.
  robots: { red: 0, blue: 0 },
  robotsEntered: { red: false, blue: false },
  robotsNext: null, // a different count that is being confirmed
  tracked: [],      // where the camera has all the robots, see followRobots() in robots.js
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
const BLOCKED = 'Something may be blocking this goal', NO_YELLOW = 'No yellow pin found, but this goal starts with one', HARD = 'Colors were hard to read', OUTSIDE = 'Seen from outside the wall';
const PARTLY = 'Something covers a part of its stack', MAYBE_EMPTY = 'An empty goal looks the same from here', BEHIND = 'Something behind it looks like part of its stack', STEEP = 'The top hides the rest from this high up';
/** What a person hears about a goal that never had a clear look. */
const UNSURE = 'Hard to read from here';

/**
 * Adds one look. reading: { goals, toggles, robots } from readField().
 * practice: black goals may start without a yellow pin. In a match they start with one and keep it (SG10).
 */
export function addLook(match, reading, now, practice = false) {
  const goals = { ...match.goals }, toggles = { ...match.toggles };
  for (const id of GOAL_IDS) if (reading.goals[id]) goals[id] = lookAtGoal(goals[id], reading.goals[id], now, practice);
  for (const q of QUADRANTS) if (reading.toggles[q]) toggles[q] = lookAtToggle(toggles[q], reading.toggles[q], now);
  return countRobots({ ...match, goals, toggles, tracked: reading.robots ? followRobots(match.tracked, reading.robots) : match.tracked });
}

/** Someone who points the phone at a goal and sees nothing happen should hear why. */
function waitFor(spot, reason) {
  if (spot.value !== null) return spot;
  const times = spot.waits?.reason === reason ? spot.waits.times + 1 : 1;
  return { ...spot, waits: { reason, times }, check: times >= PATIENCE ? reason : spot.check };
}

const byHand = (spot) => spot.handling === 'edited' || spot.handling === 'held';

/**
 * A robot covers the goal, maybe with the lowest pins. What was read there can be a part of it. But pins go on and come off at
 * the top, so when the rest fits, everything down there is still as it was. Returns null when it doesn't fit.
 */
function fillIn(halves, old) {
  const end = Math.min(halves.length, old.length), covered = 3;
  for (let low = 0; low <= covered; low++) {
    if (end - low >= 2 && halves.slice(low, end).every((half, i) => half === old[low + i])) return [...old.slice(0, low), ...halves.slice(low)];
  }
  // All of a short stack can be down there. Then only what came on top of it shows.
  const more = [...old, ...halves.slice(old.length)];
  return pins(old) && old.length <= covered && more.length > old.length && !stackProblem(more) ? more : null;
}

function lookAtGoal(spot, { halves: read, confidence, note, room, covered }, now, practice) {
  const old = spot.value, whole = covered && old && (!spot.blind || isChecked(spot)) ? fillIn(read, old) : null, halves = whole ?? read;
  // Either empty or one pin of the goal's own color. That can't change anything, but whoever is waiting for this goal can do something about it.
  if (note === MAYBE_EMPTY) {
    const expected = spot.value !== null && (!spot.value.length || sameCount(halves, spot.value));
    return expected || byHand(spot) ? spot : { ...spot, check: 'Look at it from farther away' };
  }
  if (note === BLOCKED || (note === PARTLY && !whole)) return waitFor(spot, 'Something is in front of it');
  if (note === BEHIND) return waitFor(spot, 'Something is right behind it. Move a bit to the side');
  if (note === STEEP) return waitFor(spot, 'Look at it from farther away');
  // Unreadable says nothing about the goal. Keep what we had.
  if (confidence < 0.4 || !(note === null || note === HARD || note === PARTLY || (practice && note === NO_YELLOW))) return spot;
  const fewer = old !== null && pins(halves) < pins(old);
  // The top has to be in the picture too. A stack cut off by the edge looks like a shorter one, and up to two halves
  // in a row can be hidden inside cups, so only three clear ones show that nothing comes after them.
  if (room < Math.max(halves.length + 3, fewer ? old.length + 1 : 0)) return waitFor(spot, 'Show the top of its stack');
  // A whole stack gone at once is far more often a robot in front of the goal.
  if (fewer && !pins(halves) && pins(old) > 1) return { ...spot, next: null, check: 'The stack seems to be gone' };
  const next = settle(spot, halves, sameCount, old === null ? LOOKS.first : fewer ? LOOKS.fewer : LOOKS.more, now, note !== HARD && note !== PARTLY);
  return { ...next, blind: !!(next.value === old ? spot.blind && (covered || !sameCount(halves, old)) : covered && !whole) };
}

function lookAtToggle(spot, { color, confidence, note }, now) {
  if (confidence < 0.5 || (note !== null && note !== OUTSIDE)) return spot;
  return settle(spot, color, (a, b) => a === b, spot.value === null ? LOOKS.first : LOOKS.more, now);
}

/** clear: false when this look was hard to read. Then a person should check the value, until a clear look agrees with it. */
function settle(spot, value, same, needed, now, clear = true) {
  if (spot.value !== null && same(value, spot.value)) {
    const seen = { ...spot, seenAt: now, next: null, check: clear || spot.check !== UNSURE ? null : UNSURE };
    // The same pins in another order, or with another cup on top, are worth the same. But the drawing has to match what's there.
    if (`${value}` === `${spot.value}` || !clear || byHand(spot)) return seen;
    const times = `${value}` === `${spot.next?.value}` ? spot.next.times + 1 : 1;
    return times < LOOKS.more ? { ...seen, next: { value, times, clear } } : { ...seen, value };
  }
  // What a person entered stays. The app only says that it sees something else.
  if (byHand(spot)) return { ...spot, check: 'The camera shows something different' };
  const before = spot.next && same(value, spot.next.value) ? spot.next : { times: 0, clear: false }, next = { value, times: before.times + 1, clear: clear || before.clear };
  return next.times < needed ? { ...spot, next } : { ...blank, value, seenAt: now, check: next.clear ? null : UNSURE };
}

// Robots

/** The robots the camera is sure about: { x, y, side, inside }. side is null when it can't tell their alliance, and inside means in the Midfield. */
export function robotsSeen({ tracked }) {
  const known = tracked.filter(isSure), sides = alliancesOf(known);
  return known.map((robot, i) => ({ x: robot.x, y: robot.y, side: sides[i], inside: inMidfield(robot) }));
}

/** What the camera counts in the Midfield. What a person entered stays. */
function robotCount(match) {
  const seen = robotsSeen(match), count = (side) => (match.robotsEntered[side] ? match.robots[side] : seen.filter((robot) => robot.inside && robot.side === side).length);
  return { red: count('red'), blue: count('blue') };
}

function countRobots(match) {
  const now = robotCount(match), next = match.robotsNext, same = (count) => count?.red === now.red && count.blue === now.blue;
  if (same(match.robots)) return next ? { ...match, robotsNext: null } : match;
  const times = same(next) ? next.times + 1 : 1;
  return times < LOOKS.robots ? { ...match, robotsNext: { ...now, times } } : { ...match, robots: now, robotsNext: null };
}

/** The robots as they are drawn: where the camera has them. An alliance's count that a person entered wins, so when it's different, its robots stand at fixed places. */
export function robotsToDraw(match) {
  const seen = robotsSeen(match), { robots, robotsEntered: entered } = match, drawn = seen.filter((robot) => robot.side !== null || !robot.inside || !(entered.red && entered.blue));
  return ['red', 'blue'].reduce((all, side) => {
    const parked = (robot) => robot.inside && robot.side === side;
    if (!entered[side] || all.filter(parked).length === robots[side]) return all;
    return [...all.filter((robot) => !parked(robot)), ...[110, -110].slice(0, robots[side]).map((y) => ({ x: side === 'red' ? -300 : 300, y, side, inside: true }))];
  }, drawn);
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

/** For switching from practice to a match, where a black goal always starts with a yellow pin: looks again where the camera saw none, see NO_YELLOW. */
export const forMatch = (match) => GOAL_IDS.reduce((next, id) => {
  const { value, handling } = match.goals[id], black = GOALS[id].kind === 'neutral' || GOALS[id].kind === 'center';
  const none = value !== null && (!value.length || (value.length === 1 && (value[0] === 'red' || value[0] === 'blue')));
  return black && none && handling !== 'edited' ? lookAgain(next, 'goals', id) : next;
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
  return isQuadrant(zone) ? approveToggle(next, zone) : { ...next, robotsEntered: { red: true, blue: true }, robotsNext: null };
}

export const setRobots = (match, count, alliance) => ({
  ...match, robots: { ...match.robots, [alliance]: Math.min(Math.max(count, 0), 2) }, robotsEntered: { ...match.robotsEntered, [alliance]: true }, robotsNext: null,
});
/** Lets the camera count an alliance's robots again. */
export function countRobotsAgain(match, alliance) {
  const next = { ...match, robotsEntered: { ...match.robotsEntered, [alliance]: false }, robotsNext: null };
  return { ...next, robots: robotCount(next) };
}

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
/** The camera's count of the robots in the Midfield needs a yes from a person. */
export const robotsToCheck = ({ tracked, robotsEntered: { red, blue } }) => tracked.length > 0 && !(red && blue);
export const zoneNeedsLook = (match, zone) =>
  goalsToCheck(match).some((id) => GOALS[id].zone === zone) || togglesToCheck(match).includes(zone) || (zone === 'center' && robotsToCheck(match));

/** What still has to be answered before the score can be trusted, in plain words. */
export function openItems(match) {
  const items = [], goals = goalsToCheck(match).length, toggles = togglesToCheck(match).length;
  if (goals) items.push(goals === 1 ? '1 goal to check' : `${goals} goals to check`);
  if (toggles) items.push(toggles === 1 ? '1 toggle to check' : `${toggles} toggles to check`);
  if (robotsToCheck(match)) items.push('midfield robots to check');
  else if (!match.robotsEntered.red || !match.robotsEntered.blue) items.push('midfield robots not entered');
  if (match.autonomous === 'notSet') items.push('autonomous bonus not set');
  return items;
}
