import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { goalsToCheck, togglesToCheck } from '../js/core/card.js';
import { addLook, mapState, newMap, setSpot } from '../js/core/livemap.js';
import { newState, score } from '../js/core/scoring.js';

// Just enough of a browser for the model.
const stored = new Map(), pages = [];
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
let writes = 0;
define('localStorage', { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => { writes += 1; stored.set(key, value); } });
define('location', { pathname: '/', search: '', hash: '' });
const visit = (state, title, address) => { pages.push(address); location.hash = address.includes('#') ? address.slice(address.indexOf('#')) : ''; };
define('history', { pushState: visit, replaceState: visit });
define('addEventListener', () => {});
const { model } = await import('../js/model.js');

beforeEach(() => { stored.clear(); pages.length = 0; location.hash = ''; clearTimeout(model.savingSoon); model.savingSoon = null; model.newMatch(); writes = 0; });

const look = (goals, toggles) => ({
  goals: Object.fromEntries(Object.entries(goals).map(([id, halves]) => [id, { halves, confidence: 0.8, note: null, room: 12 }])),
  toggles: Object.fromEntries(Object.entries(toggles).map(([q, color]) => [q, { color, confidence: 0.9, note: null }])),
});
/** A field that was partly seen: one tall stack, one blue pin, a red and a yellow toggle. */
const partly = () => {
  let map = newMap();
  for (let i = 0; i < 4; i++) map = addLook(map, look({ red1Alliance: ['yellow', 'hidden', 'red', 'hidden', 'red'], blue1Neutral: ['blue'] }, { red1: 'red', red2: 'yellow' }), i);
  return map;
};
const points = (state) => ['red', 'blue'].map((side) => score(state, side).total);

test('finishing shows the live score on a new score sheet and asks about the rest', () => {
  model.set({ nextAutonomous: 'red', screen: 'live' });
  const map = partly(), live = points(mapState(map, { ...newState(), autonomous: model.nextAutonomous }));
  model.finishLive(map);
  assert.deepEqual(points(model.card.state), live);
  assert.deepEqual(live, [32, 5]);
  // Every goal that was never seen, and every toggle that is red or was never seen.
  assert.deepEqual(goalsToCheck(model.card), ['center', 'red1Neutral', 'red2Neutral', 'red2Alliance', 'blue1Alliance', 'blue2Neutral', 'blue2Alliance']);
  assert.deepEqual(togglesToCheck(model.card), ['red1', 'blue1', 'blue2']);
  assert.equal(model.screen, 'score');
  assert.equal(model.liveMap, null);
});

test('looks are saved at most once a second, and changes by hand at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const map = partly(), saved = () => JSON.parse(stored.get('stackscore.match')).liveMap;
  for (let i = 0; i < 20; i++) { model.showLook(map); t.mock.timers.tick(250); }
  assert.equal(writes, 5);
  assert.deepEqual(saved(), map);
  const fixed = setSpot(map, 'rollers', 'blue2', 'blue', 0);
  model.set({ liveMap: fixed });
  assert.deepEqual(saved(), fixed);
});

test('a reload goes on with the live match', () => {
  const map = partly();
  model.set({ screen: 'live', liveMap: map, practice: true });
  Object.assign(model, { screen: 'home', liveMap: null, practice: false });
  model.start();
  assert.equal(location.hash, '#live');
  assert.equal(model.screen, 'live');
  assert.deepEqual(model.liveMap, map);
  assert.ok(model.practice && model.hasLive);
});

test('a match saved before live scoring existed still opens, and a damaged map is left out', () => {
  model.startByHand();
  const old = JSON.parse(stored.get('stackscore.match'));
  for (const liveMap of [undefined, null, {}, { goals: {}, rollers: {} }, 'x']) {
    stored.set('stackscore.match', JSON.stringify({ ...old, liveMap, practice: undefined }));
    model.start();
    assert.equal(model.liveMap, null);
    assert.equal(model.practice, false);
    assert.equal(model.matchId, old.matchId);
  }
});

test('any other new match ends the live one', () => {
  model.set({ liveMap: partly(), practice: true });
  model.startByHand();
  assert.equal(model.liveMap, null);
  assert.equal(model.practice, false);
});
