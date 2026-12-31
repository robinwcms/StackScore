import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAYBE_EMPTY } from '../js/core/analyzer.js';
import { applyPhoto, goalsToCheck, newCard } from '../js/core/card.js';
import { addLook, forMatch, lookAgain, mapReading, mapState, newMap, seenCount, setSpot, spotStatus } from '../js/core/livemap.js';
import { score } from '../js/core/scoring.js';

const clear = (halves, more = {}) => ({ halves, confidence: 0.8, note: null, room: 12, ...more });
const roller = (color, more = {}) => ({ color, confidence: 0.9, note: null, ...more });
const show = (map, goals, toggles = {}, times = 10) => {
  for (let i = 0; i < times; i++) map = addLook(map, { goals, toggles }, i * 300);
  return map;
};
const points = (map) => ['red', 'blue'].map((side) => score(mapState(map), side).total);
const TALL = ['yellow', 'hidden', 'red', 'hidden', 'red'];

test('a new map is 0 to 0 and says nothing has been seen', () => {
  assert.deepEqual(points(newMap()), [0, 0]);
  assert.equal(spotStatus(newMap().goals.center, 0), 'unseen');
});

test('looking at the same goal for longer never adds more points', () => {
  const once = show(newMap(), { red1Alliance: clear(TALL) }, { red1: roller('red') });
  assert.deepEqual(points(once), [20, 0]);
  assert.deepEqual(points(show(once, { red1Alliance: clear(TALL) }, { red1: roller('red') }, 200)), [20, 0]);
});

test('one wrong look changes nothing', () => {
  const map = show(newMap(), { red1Alliance: clear(TALL) });
  assert.deepEqual(show(map, { red1Alliance: clear(['blue']) }, {}, 1).goals.red1Alliance.value, TALL);
});

test('whatever is out of view keeps its value', () => {
  const map = show(newMap(), { red1Alliance: clear(TALL) }, { red1: roller('blue') });
  const later = show(map, { blue1Alliance: clear(['blue']), red1Alliance: clear([], { room: -1 }) }, { blue1: roller('red') }, 50);
  assert.deepEqual(later.goals.red1Alliance.value, TALL);
  assert.equal(later.rollers.red1.value, 'blue');
});

test('a flipped roller is picked up when it is seen again', () => {
  const map = show(newMap(), {}, { red1: roller('blue') });
  assert.equal(show(map, {}, { red1: roller('red') }).rollers.red1.value, 'red');
});

test('pins that were taken off come off the map, but only after more looks', () => {
  const map = show(newMap(), { red1Alliance: clear(TALL) }), short = { red1Alliance: clear(['yellow', 'hidden', 'red']) };
  assert.deepEqual(show(map, short, {}, 5).goals.red1Alliance.value, TALL);
  assert.deepEqual(show(map, short, {}, 8).goals.red1Alliance.value, ['yellow', 'hidden', 'red']);
});

test('a blocked goal, a cut-off stack and a stack that vanishes all keep the old value', () => {
  const map = show(newMap(), { red1Alliance: clear(TALL) });
  const same = (reading) => assert.deepEqual(show(map, { red1Alliance: reading }, {}, 60).goals.red1Alliance.value, TALL);
  same(clear([], { note: 'Something may be blocking this goal', confidence: 0.45 }));
  same(clear(['yellow'], { room: 3 }));
  same(clear([]));
  assert.equal(spotStatus(show(map, { red1Alliance: clear([]) }).goals.red1Alliance, 0), 'check');
});

test('a goal that may be empty changes nothing from close by, and says to look from farther away', () => {
  const close = { red1Alliance: clear(['red'], { note: MAYBE_EMPTY, confidence: 0.35 }) }, asks = 'Look at it from farther away';
  const goal = (map) => { const { value, check } = map.goals.red1Alliance; return [value, check]; };
  assert.deepEqual(goal(show(newMap(), close)), [null, asks]);
  assert.deepEqual(goal(show(show(newMap(), close), { red1Alliance: clear(['red']) })), [['red'], null]);
  // It fits both of these, so there is nothing to ask.
  for (const known of [[], ['red']]) assert.deepEqual(goal(show(show(newMap(), { red1Alliance: clear(known) }), close)), [known, null]);
  assert.deepEqual(goal(show(show(newMap(), { red1Alliance: clear(TALL) }), close)), [TALL, asks]);
  assert.deepEqual(goal(show(setSpot(newMap(), 'goals', 'red1Alliance', TALL, 0), close)), [TALL, null]);
});

test('a correction by hand is never overwritten', () => {
  const map = setSpot(newMap(), 'goals', 'red1Alliance', ['red'], 0), later = show(map, { red1Alliance: clear(TALL) }, {}, 60);
  assert.deepEqual(later.goals.red1Alliance.value, ['red']);
  assert.equal(spotStatus(later.goals.red1Alliance, 0), 'check');
});

test('a black goal can only be empty in practice', () => {
  const empty = { center: clear([], { note: 'No pins found, but this goal starts with one', confidence: 0.4 }) };
  assert.equal(show(newMap(), empty).goals.center.value, null);
  let map = newMap();
  for (let i = 0; i < 4; i++) map = addLook(map, { goals: empty, toggles: {} }, i * 300, true);
  assert.deepEqual(map.goals.center.value, []);
});

test('looking again forgets what was there, even a correction by hand', () => {
  const fixed = setSpot(show(newMap(), { red1Alliance: clear(TALL) }), 'goals', 'red1Alliance', ['red'], 0), again = lookAgain(fixed, 'goals', 'red1Alliance');
  assert.equal(seenCount(fixed), 1);
  assert.equal(seenCount(again), 0);
  assert.deepEqual(show(again, { red1Alliance: clear([]) }).goals.red1Alliance.value, []);
});

test('switching from practice to a match looks again at black goals the camera called empty', () => {
  const empty = clear([], { note: 'No pins found, but this goal starts with one', confidence: 0.4 });
  let map = newMap();
  for (let i = 0; i < 4; i++) map = addLook(map, { goals: { center: empty, red1Neutral: empty, blue1Neutral: clear(TALL), red1Alliance: clear([]) }, toggles: {} }, 0, true);
  const match = forMatch(setSpot(map, 'goals', 'red1Neutral', [], 0));
  assert.equal(match.goals.center.value, null);
  assert.deepEqual(match.goals.red1Neutral.value, [], 'entered by hand, so it stays');
  assert.deepEqual([match.goals.blue1Neutral.value, match.goals.red1Alliance.value], [TALL, []]);
});

test('finishing gives the score sheet the same score, and it asks about what was never seen', () => {
  const map = show(newMap(), { red1Alliance: clear(TALL), blue1Alliance: clear(['blue']) }, { red1: roller('blue') }), card = applyPhoto(newCard(), mapReading(map), 0);
  assert.deepEqual(['red', 'blue'].map((side) => score(card.state, side).total), points(map));
  assert.ok(goalsToCheck(card).includes('center') && !goalsToCheck(card).includes('red1Alliance'));
});
