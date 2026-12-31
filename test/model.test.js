import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { addLook, addPin, newMatch, setToggle } from '../js/core/match.js';

// Just enough of a browser for the model.
const stored = new Map(), pages = [];
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
let writes = 0;
define('localStorage', { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => { writes += 1; stored.set(key, value); }, removeItem: (key) => stored.delete(key) });
define('location', { pathname: '/', search: '', hash: '' });
const visit = (state, title, address) => { pages.push(address); location.hash = address.includes('#') ? address.slice(address.indexOf('#')) : ''; };
define('history', { pushState: visit, replaceState: visit });
define('addEventListener', () => {});
const { model } = await import('../js/model.js');
const { removeOldPhotos } = await import('../js/storage.js');

const forget = () => { clearTimeout(model.savingSoon); Object.assign(model, { savingSoon: null, match: newMatch(), practice: false, screen: 'start' }); };
beforeEach(() => { forget(); stored.clear(); pages.length = 0; location.hash = ''; writes = 0; });

/** A field that was partly seen: one tall stack, one blue pin and a red toggle. */
const partly = () => {
  const goals = { red1Alliance: ['yellow', 'hidden', 'red'], blue1Neutral: ['blue'] };
  const look = { goals: Object.fromEntries(Object.entries(goals).map(([id, halves]) => [id, { halves, confidence: 0.8, note: null, room: 12 }])), toggles: { red1: { color: 'red', confidence: 0.9, note: null } } };
  return [0, 1, 2, 3].reduce((match, now) => addLook(match, look, now), newMatch());
};
const saved = () => JSON.parse(stored.get('stackscore.live-match'));

test('looks are saved at most once a second, and changes by hand at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const match = partly();
  for (let i = 0; i < 20; i++) { model.showLook(match); t.mock.timers.tick(250); }
  assert.equal(writes, 5);
  assert.deepEqual(saved().match, match);
  model.edit(setToggle, 'blue', 'blue2');
  assert.equal(saved().match.toggles.blue2.value, 'blue');
});

test("a look doesn't undo what was entered by hand in the meantime", () => {
  model.set({ match: { ...partly(), autonomous: 'red', robots: { red: 1, blue: 0 } } });
  model.showLook(partly()); // the worker's copy knows nothing about these
  assert.deepEqual([model.match.autonomous, model.match.robots.red, model.seen], ['red', 1, 3]);
});

test('a reload goes straight back to the camera, with the same score', () => {
  const match = partly();
  model.set({ match, practice: true, screen: 'live' });
  forget();
  model.start();
  assert.equal(location.hash, '#live');
  assert.deepEqual([model.screen, model.practice, model.match], ['live', true, match]);
});

test('the next day it opens on the start screen, with the match still there', () => {
  model.set({ match: partly(), screen: 'live' });
  stored.set('stackscore.live-match', JSON.stringify({ ...saved(), at: Date.now() - 20 * 3600 * 1000 }));
  forget();
  model.start();
  assert.deepEqual([model.screen, location.hash, model.seen], ['start', '', 3]);
});

test('without a match it opens on the start screen, whatever was open last', () => {
  model.set({ screen: 'live' });
  forget();
  model.start();
  assert.deepEqual([model.screen, location.hash], ['start', '']);
});

test('a damaged match is left out, and so is one from before the app was only live', () => {
  model.set({ match: partly(), screen: 'live' });
  const good = saved();
  for (const bad of [null, {}, { ...good, match: { ...good.match, goals: {} } }, { ...good, version: 0 }, 'x']) {
    forget();
    stored.set('stackscore.live-match', JSON.stringify(bad));
    model.start();
    assert.deepEqual(model.match, newMatch());
  }
});

test('the first start clears away the photos an older version kept', () => {
  const dropped = [];
  define('indexedDB', { deleteDatabase: (name) => { dropped.push(name); return {}; } });
  for (const key of ['stackscore.match', 'stackscore.corners', 'someone-else']) stored.set(key, '1');
  removeOldPhotos();
  assert.deepEqual([dropped, [...stored.keys()]], [['stackscore'], ['someone-else']]);
});

test('an unknown address opens the start screen', () => {
  location.hash = '#corners';
  model.followAddress();
  assert.deepEqual([model.screen, location.hash], ['start', '']);
});

test('a new match starts from nothing but keeps the practice setting', () => {
  model.set({ match: addPin(partly(), 'red', 'center'), practice: true, tab: 'red1' });
  model.newMatch();
  assert.deepEqual([model.hasMatch, model.seen, model.practice, model.tab], [false, 0, true, 'overview']);
});
