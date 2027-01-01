// How the camera's looks and changes by hand come together in the app's own copy of the field.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAYBE_EMPTY, PARTLY } from '../js/core/analyzer.js';
import * as m from '../js/core/match.js';
import { countZone, score, stackOf, toggleOf } from '../js/core/scoring.js';

const clear = (halves, more = {}) => ({ halves, confidence: 0.8, note: null, room: 12, ...more });
const roller = (color, more = {}) => ({ color, confidence: 0.9, note: null, ...more });
const show = (match, goals, toggles = {}, times = 10) => {
  for (let i = 0; i < times; i++) match = m.addLook(match, { goals, toggles }, i * 300);
  return match;
};
/** What the camera sees with robots standing at these places on a bare floor: [x, y, 'red' or 'blue' or null when it can't tell]. */
const withRobots = (...places) => {
  const busy = Float32Array.from({ length: 120 * 120 }, (_, cell) => {
    const x = (cell % 120) * 30 - 1785, y = 1785 - Math.floor(cell / 120) * 30;
    return places.some(([a, b]) => Math.abs(x - a) < 180 && Math.abs(y - b) < 180) ? 1 : 0;
  });
  const found = places.map(([x, y, side]) => ({ x, y, sure: 4, red: { red: 3, blue: -3 }[side] ?? 0 }));
  return { found, floor: { busy, tint: new Uint8Array(120 * 120).fill(4) }, eye: { x: 0, y: -3000, z: 1700 } };
};
const showRobots = (match, robots, times = 12) => {
  for (let i = 0; i < times; i++) match = m.addLook(match, { goals: {}, toggles: {}, robots }, i * 300);
  return match;
};
const points = (match) => ['red', 'blue'].map((side) => score(m.stateOf(match), side).total);
const TALL = ['yellow', 'hidden', 'red', 'hidden', 'red'];

// What the camera sees

test('a new match is 0 to 0 and says nothing has been seen', () => {
  assert.deepEqual(points(m.newMatch()), [0, 0]);
  assert.equal(m.seenCount(m.newMatch()), 0);
  assert.equal(m.spotStatus(m.newMatch().goals.center, 0), 'unseen');
});

test('looking at the same goal for longer never adds more points', () => {
  const once = show(m.newMatch(), { red1Alliance: clear(TALL) }, { red1: roller('red') });
  assert.deepEqual(points(once), [20, 0]);
  assert.deepEqual(points(show(once, { red1Alliance: clear(TALL) }, { red1: roller('red') }, 200)), [20, 0]);
});

test('one wrong look changes nothing', () => {
  const match = show(m.newMatch(), { red1Alliance: clear(TALL) });
  assert.deepEqual(show(match, { red1Alliance: clear(['blue']) }, {}, 1).goals.red1Alliance.value, TALL);
});

test('panning adds up, and whatever is out of view keeps its value', () => {
  const left = show(m.newMatch(), { red1Alliance: clear(TALL) }, { red1: roller('blue') });
  assert.deepEqual(points(left), [10, 10]);
  const both = show(left, { blue1Alliance: clear(['blue']) }, { blue1: roller('red') }, 50);
  assert.deepEqual(both.goals.red1Alliance.value, TALL);
  assert.equal(both.toggles.red1.value, 'blue');
  assert.deepEqual(points(both), [10, 15]);
});

test('a flipped roller is picked up when the phone comes back to it', () => {
  const before = show(m.newMatch(), { red1Alliance: clear(TALL) }, { red1: roller('blue') });
  const after = show(before, { red1Alliance: clear(TALL) }, { red1: roller('red') });
  assert.equal(after.toggles.red1.value, 'red');
  assert.deepEqual([points(before), points(after)], [[10, 10], [20, 0]]);
});

test('pins that were taken off come off the score, but only after more looks', () => {
  const match = show(m.newMatch(), { red1Alliance: clear(TALL) }), short = { red1Alliance: clear(['yellow', 'hidden', 'red']) };
  assert.deepEqual(show(match, short, {}, 5).goals.red1Alliance.value, TALL);
  assert.deepEqual(show(match, short, {}, 8).goals.red1Alliance.value, ['yellow', 'hidden', 'red']);
});

test('a blocked goal, a cut-off stack and a stack that vanishes all keep the old value', () => {
  const match = show(m.newMatch(), { red1Alliance: clear(TALL) });
  const same = (reading) => assert.deepEqual(show(match, { red1Alliance: reading }, {}, 60).goals.red1Alliance.value, TALL);
  same(clear([], { note: 'Something may be blocking this goal', confidence: 0.45 }));
  same(clear(['yellow'], { room: 3 }));
  same(clear([], { confidence: 0.35, note: 'Colors were hard to read' }));
  // With or without an empty cup in its place.
  for (const gone of [[], ['hidden']]) {
    same(clear(gone));
    assert.equal(m.spotStatus(show(match, { red1Alliance: clear(gone) }).goals.red1Alliance, 0), 'check');
  }
});

test('pins that something in front of the goal hides stay as they were, and only the top can change', () => {
  const plate = ['blue', ...TALL.slice(1)], known = show(m.newMatch(), { red1Alliance: clear(TALL) }), goal = (match, halves, more) => show(match, { red1Alliance: clear(halves, more) }).goals.red1Alliance;
  for (const note of ['Colors were hard to read', PARTLY]) {
    const robot = { covered: true, note };
    // The blue license plate of a robot is where the lowest pin was.
    assert.deepEqual(goal(known, plate, robot).value, TALL);
    assert.deepEqual(goal(known, [...plate, 'hidden', 'yellow'], robot).value, [...TALL, 'hidden', 'yellow']);
    assert.deepEqual(goal(known, plate.slice(0, 3), robot).value, TALL.slice(0, 3));
  }
  assert.deepEqual(goal(known, plate).value, plate, 'with nothing in front, everything can change');
  // A stack that was never seen without a robot in front has to prove its lowest pins first.
  const robot = { covered: true, note: 'Colors were hard to read' }, hidden = show(m.newMatch(), { red1Alliance: clear(plate, robot) });
  assert.deepEqual(goal(hidden, TALL, robot).value, TALL);
  assert.deepEqual(goal(show(hidden, { red1Alliance: clear(plate) }), TALL, robot).value, plate);
  assert.deepEqual(goal(m.approveZone(hidden, 'red1'), TALL, robot).value, plate);
  // The same when all of a short stack is hidden, and only the pin that a robot puts on top of it shows.
  const short = show(m.newMatch(), { red1Alliance: clear(['yellow']) });
  assert.deepEqual(goal(short, ['blue', 'hidden', 'red'], robot).value, ['yellow', 'hidden', 'red']);
  assert.deepEqual(goal(show(m.newMatch(), { red1Alliance: clear([]) }), ['yellow', 'hidden', 'red'], robot).value, ['yellow', 'hidden', 'red'], 'an empty goal has nothing to keep');
  // Without a look from before, there's nothing to fill in.
  const { value, check } = goal(m.newMatch(), plate, { covered: true, note: PARTLY });
  assert.deepEqual([value, check], [null, 'Something is in front of it']);
});

test('a cup put on top is worth nothing, but it is drawn', () => {
  const known = show(m.newMatch(), { red1Alliance: clear(TALL) }), more = [...TALL, 'hidden'], after = (match, times, look = {}) => show(match, { red1Alliance: clear(more, look) }, {}, times);
  assert.deepEqual(after(known, 3).goals.red1Alliance.value, TALL);
  assert.deepEqual([after(known, 4).goals.red1Alliance.value, points(after(known, 4))], [more, points(known)]);
  // Not when it was hard to read, and never over what a person entered.
  assert.deepEqual(after(known, 20, { note: 'Colors were hard to read' }).goals.red1Alliance.value, TALL);
  const entered = after(m.setStack(m.newMatch(), TALL, 'red1Alliance'), 20).goals.red1Alliance;
  assert.deepEqual([entered.value, entered.check], [TALL, null]);
});

test('it says what is in the way of a goal that was never read, but not at once', () => {
  const goal = (match) => match.goals.red1Alliance, cut = { red1Alliance: clear(TALL, { room: 6 }) }, blocked = { red1Alliance: clear([], { note: 'Something may be blocking this goal', confidence: 0.45 }) };
  assert.equal(goal(show(m.newMatch(), cut, {}, 3)).check, null);
  assert.equal(goal(show(m.newMatch(), cut)).check, 'Show the top of its stack');
  assert.equal(goal(show(m.newMatch(), blocked)).check, 'Something is in front of it');
  const read = goal(show(show(m.newMatch(), cut), { red1Alliance: clear(TALL) }));
  assert.deepEqual([read.value, read.check], [TALL, null]);
  assert.equal(goal(show(show(m.newMatch(), { red1Alliance: clear(TALL) }), blocked, {}, 60)).check, null, 'a robot passing by is nothing special');
});

test('a goal that may be empty changes nothing from close by, and says to look from farther away', () => {
  const close = { red1Alliance: clear(['red'], { note: MAYBE_EMPTY, confidence: 0.35 }) }, asks = 'Look at it from farther away';
  const goal = (match) => { const { value, check } = match.goals.red1Alliance; return [value, check]; };
  assert.deepEqual(goal(show(m.newMatch(), close)), [null, asks]);
  assert.deepEqual(goal(show(show(m.newMatch(), close), { red1Alliance: clear(['red']) })), [['red'], null]);
  // It fits both of these, so there is nothing to ask.
  for (const known of [[], ['red']]) assert.deepEqual(goal(show(show(m.newMatch(), { red1Alliance: clear(known) }), close)), [known, null]);
  assert.deepEqual(goal(show(show(m.newMatch(), { red1Alliance: clear(TALL) }), close)), [TALL, asks]);
  assert.deepEqual(goal(show(m.setStack(m.newMatch(), TALL, 'red1Alliance'), close)), [TALL, null]);
});

test('a black goal can only be empty, or hold a red or blue pin alone, in practice', () => {
  for (const halves of [[], ['red']]) {
    const look = { center: clear(halves, { note: 'No yellow pin found, but this goal starts with one', confidence: 0.4 }) };
    assert.equal(show(m.newMatch(), look).goals.center.value, null);
    let match = m.newMatch();
    for (let i = 0; i < 4; i++) match = m.addLook(match, { goals: look, toggles: {} }, i * 300, true);
    assert.deepEqual(match.goals.center.value, halves);
  }
});

test('switching from practice to a match looks again at black goals where the camera saw no yellow pin', () => {
  const look = (halves) => clear(halves, { note: 'No yellow pin found, but this goal starts with one', confidence: 0.4 });
  let match = m.newMatch();
  for (let i = 0; i < 4; i++) match = m.addLook(match, { goals: { center: look([]), red1Neutral: look([]), red2Neutral: look(['blue']), blue1Neutral: clear(TALL), red1Alliance: clear([]) }, toggles: {} }, 0, true);
  const real = m.forMatch(m.setStack(match, [], 'red1Neutral'));
  assert.deepEqual([match.goals.red2Neutral.value, real.goals.red2Neutral.value, real.goals.center.value], [['blue'], null, null]);
  assert.deepEqual(real.goals.red1Neutral.value, [], 'entered by hand, so it stays');
  assert.deepEqual([real.goals.blue1Neutral.value, real.goals.red1Alliance.value], [TALL, []]);
});

test('a goal that was only ever hard to read counts, but a person should look at it', () => {
  const hard = { red1Alliance: clear(TALL, { confidence: 0.55, note: 'Colors were hard to read' }) }, goal = (match) => { const { value, check } = match.goals.red1Alliance; return [value, check]; };
  const match = show(m.newMatch(), hard);
  assert.deepEqual(goal(match), [TALL, 'Hard to read from here']);
  assert.deepEqual(points(match), [10, 0]);
  assert.deepEqual(goal(show(match, { red1Alliance: clear(TALL) }, {}, 1)), [TALL, null], 'one clear look that agrees is enough');
  assert.deepEqual(goal(show(show(m.newMatch(), { red1Alliance: clear(TALL) }), hard)), [TALL, null]);
});

test('something the camera has not seen for a while fades, but what a person entered does not', () => {
  const seen = show(m.newMatch(), { center: clear(['yellow']) }).goals.center, entered = m.setStack(m.newMatch(), ['yellow'], 'center').goals.center;
  assert.deepEqual([m.spotStatus(seen, 5000), m.spotStatus(seen, 60_000)], ['fresh', 'old']);
  assert.equal(m.spotStatus(entered, 60_000), 'fresh');
});

// Robots in the Midfield. Each one is worth 8, and the center goal's yellow pins go to the alliance with more of them (SC5, SC6).

const YELLOWS = ['yellow', 'hidden', 'yellow']; // 20 points for whoever has more robots
const [NEAR, OTHER, FAR] = [[250, 100], [-300, -100], [1200, -200]];

test('the camera counts the robots in the Midfield, and the center goal follows at once', () => {
  const field = m.setStack(m.newMatch(), YELLOWS, 'center'), one = withRobots([...NEAR, 'red'], [...FAR, 'blue']);
  assert.deepEqual(points(showRobots(field, one, 4)), [0, 0], 'not after a few looks');
  const match = showRobots(field, one);
  assert.deepEqual([match.robots, points(match)], [{ red: 1, blue: 0 }, [28, 0]]);
  // Then the blue one drives in too.
  const both = showRobots(match, withRobots([...NEAR, 'red'], [...OTHER, 'blue']));
  assert.deepEqual([both.robots, points(both)], [{ red: 1, blue: 1 }, [8, 8]]);
});

test('a robot that only drives through does not count', () => {
  const inside = showRobots(m.newMatch(), withRobots([...NEAR, 'red']), 6), after = showRobots(inside, withRobots([...FAR, 'red']));
  assert.deepEqual([inside.robots, after.robots], [{ red: 0, blue: 0 }, { red: 0, blue: 0 }]);
});

test('it knows where all four robots are, and which of them are in the Midfield', () => {
  const places = [[...NEAR, 'red'], [...OTHER, 'blue'], [...FAR, 'blue'], [-900, 1000, 'red']], seen = m.robotsSeen(showRobots(m.newMatch(), withRobots(...places)));
  for (const [x, y, side] of places) {
    const robot = seen.find((r) => Math.hypot(r.x - x, r.y - y) < 50);
    assert.deepEqual([robot?.side, robot?.inside], [side, Math.abs(x) + Math.abs(y) < 600]);
  }
});

test('a count entered by hand changes the center goal at once, and the camera leaves it alone', () => {
  const field = showRobots(m.setStack(m.newMatch(), YELLOWS, 'center'), withRobots([...NEAR, 'red'])), fixed = m.setRobots(field, 2, 'blue');
  assert.deepEqual([points(field), points(fixed)], [[28, 0], [8, 36]]);
  const later = showRobots(fixed, withRobots([...NEAR, 'red'], [...OTHER, 'red']));
  assert.deepEqual(later.robots, { red: 2, blue: 2 }, 'the other alliance is still counted by the camera');
  // The drawing shows what counts: two blue ones at fixed places.
  assert.equal(m.robotsToDraw(later).filter((robot) => robot.side === 'blue' && robot.inside).length, 2);
  // Tapping the chosen number again gives it back to the camera.
  const again = m.countRobotsAgain(later, 'blue');
  assert.deepEqual([again.robots, again.robotsEntered.blue], [{ red: 2, blue: 0 }, false]);
});

test("a robot whose alliance isn't clear doesn't count for anyone, but it is drawn", () => {
  const match = showRobots(m.newMatch(), withRobots([...NEAR, null]));
  assert.deepEqual(match.robots, { red: 0, blue: 0 });
  assert.deepEqual(m.robotsToDraw(match).map(({ side, inside }) => [side, inside]), [[null, true]]);
});

test("the camera's count of the robots needs a yes from a person", () => {
  const match = showRobots(m.newMatch(), withRobots([...NEAR, 'red'])), yes = m.approveZone(match, 'center');
  assert.ok(m.zoneNeedsLook(match, 'center') && m.openItems(match).includes('midfield robots to check'));
  assert.ok(!m.zoneNeedsLook(yes, 'center') && !m.openItems(yes).some((item) => item.includes('robots')));
  assert.deepEqual([yes.robots, showRobots(yes, withRobots([...FAR, 'red'])).robots], [{ red: 1, blue: 0 }, { red: 1, blue: 0 }]);
});

// Changes by hand

test('a correction by hand is never overwritten', () => {
  const match = show(m.setStack(m.newMatch(), ['red'], 'red1Alliance'), { red1Alliance: clear(TALL) }, {}, 60);
  assert.deepEqual(match.goals.red1Alliance.value, ['red']);
  assert.equal(m.spotStatus(match.goals.red1Alliance, 0), 'check');
  const toggled = show(m.setToggle(m.newMatch(), 'yellow', 'red1'), {}, { red1: roller('red') }, 60);
  assert.equal(toggled.toggles.red1.value, 'yellow');
});

test('looking again forgets what was there, even a correction by hand', () => {
  const fixed = m.setStack(show(m.newMatch(), { red1Alliance: clear(TALL) }), ['red'], 'red1Alliance'), again = m.lookAgain(fixed, 'goals', 'red1Alliance');
  assert.deepEqual([m.seenCount(fixed), m.seenCount(again)], [1, 0]);
  assert.deepEqual(show(again, { red1Alliance: clear([]) }).goals.red1Alliance.value, []);
});

test("pins counted by hand aren't counted again when the camera sees the goal next to it", () => {
  const byHand = ['red', 'yellow', 'blue'].reduce((match, half) => m.addPin(match, half, 'red1Neutral'), m.newMatch());
  const later = show(byHand, { red1Alliance: clear(['red']), red1Neutral: clear(['yellow']) });
  assert.deepEqual(countZone(m.stateOf(later), 'red1'), countZone(m.stateOf(byHand), 'red1'));
  // A fix to one stack doesn't stop the camera from reading the other.
  const fixed = show(m.setStack(m.newMatch(), ['blue'], 'red1Neutral'), { red1Alliance: clear(['red']) });
  assert.deepEqual(stackOf(m.stateOf(fixed), 'red1Alliance'), ['red']);
});

test('− takes a pin off the neighbor when the chosen goal has none', () => {
  const match = m.removePin(show(m.newMatch(), { red1Alliance: clear(['red']), red1Neutral: clear(['yellow']) }), 'red', 'red1Neutral');
  assert.deepEqual([stackOf(m.stateOf(match), 'red1Alliance'), stackOf(m.stateOf(match), 'red1Neutral')], [[], ['yellow']]);
});

// What still needs a person

const seenAll = () => show(m.newMatch(), Object.fromEntries(Object.keys(m.newMatch().goals).map((id) => [id, clear(['yellow'])])), { red1: roller('red'), red2: roller('blue'), blue1: roller('yellow'), blue2: roller('yellow') });

test('at the end it asks about what was never seen', () => {
  const match = show(m.newMatch(), { red1Alliance: clear(TALL) }, { red1: roller('yellow') });
  assert.ok(m.goalsToCheck(match).includes('center') && !m.goalsToCheck(match).includes('red1Alliance'));
  assert.deepEqual(m.togglesToCheck(match), ['red2', 'blue1', 'blue2']);
  assert.equal(m.reasonToLook(match, 'goals', 'center'), 'The camera never had a clear look');
  assert.equal(m.reasonToLook(match, 'goals', 'red1Alliance'), null);
});

test("someone who counts everything by hand isn't asked about the camera", () => {
  const match = m.addPin(m.newMatch(), 'red', 'center');
  assert.deepEqual([m.goalsToCheck(match), m.togglesToCheck(match)], [[], []]);
  assert.deepEqual(m.openItems(match), ['midfield robots not entered', 'autonomous bonus not set']);
});

test('a red or blue toggle always needs a yes, because the camera cannot see whether it is seated', () => {
  let match = seenAll();
  assert.deepEqual(m.togglesToCheck(match), ['red1', 'red2']);
  assert.ok(m.openItems(match).includes('2 toggles to check'));
  match = m.setToggle(m.approveToggle(match, 'red1'), 'yellow', 'red2');
  assert.deepEqual(m.togglesToCheck(match), []);
  assert.equal(toggleOf(m.stateOf(match), 'red1'), 'red');
  // If it flips after that, the yes was about something else.
  match = show(show(match, {}, { red1: roller('red') }, 20), {}, { red1: roller('blue') });
  assert.equal(toggleOf(m.stateOf(match), 'red1'), 'blue');
  assert.deepEqual(m.togglesToCheck(match), ['red1']);
});

test('"looks right" settles a whole zone, also a goal that was never seen', () => {
  const match = show(m.newMatch(), { red1Alliance: clear(TALL) }, { red1: roller('red') });
  assert.ok(m.zoneNeedsLook(match, 'red1'));
  const fine = m.approveZone(match, 'red1');
  assert.ok(!m.zoneNeedsLook(fine, 'red1') && m.zoneNeedsLook(fine, 'red2'));
  assert.deepEqual(points(fine), points(match));
  // Going back to the camera can still fill it in.
  assert.deepEqual(show(fine, { red1Neutral: clear(['yellow']) }).goals.red1Neutral.value, ['yellow']);
  // But not next to pins that were counted by hand, or they could count twice.
  const counted = m.approveZone(m.addPin(match, 'yellow', 'red1Alliance'), 'red1');
  assert.deepEqual(show(counted, { red1Neutral: clear(['yellow']) }).goals.red1Neutral.value, []);
});

test('a match that was saved and loaded goes on as before', () => {
  const match = show(m.newMatch(), { red1Alliance: clear(TALL) }, {}, 3), again = show(JSON.parse(JSON.stringify(match)), { red1Alliance: clear(TALL) }, {}, 1);
  assert.deepEqual(again.goals.red1Alliance.value, TALL);
});
