// How photos and changes by hand are put together on the score sheet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as sheet from '../js/core/card.js';
import { countZone, newState, stackOf, toggleOf } from '../js/core/scoring.js';

const photo = (goals = {}, toggles = {}) => ({ goals, toggles });
const goal = (halves, confidence, note = null) => ({ halves, confidence, note, crop: null });
const toggle = (color, confidence, note = null) => ({ color, confidence, note, crop: null });
const cardOf = (...photos) => photos.reduce((card, p, i) => sheet.applyPhoto(card, p, i), sheet.newCard());
const center = (halves, confidence, note) => photo({ center: goal(halves, confidence, note) });

test('confident photos that disagree are flagged in either order', () => {
  const a = center(['yellow'], 0.85), b = center(['yellow', 'hidden', 'red'], 0.9);
  for (const card of [cardOf(a, b), cardOf(b, a)]) {
    assert.ok(sheet.zoneNeedsLook(card, 'center'));
    assert.deepEqual(stackOf(card.state, 'center'), ['yellow', 'hidden', 'red'], 'the clearer one is still used');
    assert.equal(card.goals.center.note, 'Two photos disagree');
  }
});

test('a weak reading never flags a clear one', () => {
  const weak = center([], 0.4, 'blocked'), clear = center(['yellow'], 0.9);
  assert.equal(sheet.zoneNeedsLook(cardOf(weak, clear), 'center'), false);
  assert.equal(sheet.zoneNeedsLook(cardOf(clear, weak), 'center'), false);
});

test('a disagreement survives a third photo', () => {
  const a = center(['yellow'], 0.85), b = center(['red'], 0.9);
  assert.ok(sheet.zoneNeedsLook(cardOf(a, b, a), 'center'));
  assert.ok(sheet.zoneNeedsLook(cardOf(a, a, b), 'center'));
});

test("stacks that score the same don't disagree", () => {
  assert.equal(sheet.zoneNeedsLook(cardOf(center(['yellow', 'hidden', 'red'], 0.85), center(['red', 'hidden', 'yellow'], 0.9)), 'center'), false);
});

test('toggles that disagree are flagged in either order', () => {
  // Yellow wins here, so the note can't come from the seating question.
  const a = photo({}, { red1: toggle('blue', 0.8) }), b = photo({}, { red1: toggle('yellow', 0.9) });
  for (const card of [cardOf(a, b), cardOf(b, a)]) {
    assert.equal(toggleOf(card.state, 'red1'), 'yellow');
    assert.equal(card.toggles.red1.note, 'Two photos disagree');
    assert.deepEqual(sheet.togglesToCheck(card), ['red1']);
  }
  const weak = photo({}, { red1: toggle('blue', 0.5, 'Seen from outside the wall') });
  assert.deepEqual(sheet.togglesToCheck(cardOf(b, weak)), []);
  assert.deepEqual(sheet.togglesToCheck(cardOf(weak, b)), []);
});

test('editing one goal leaves the other one warning', () => {
  let card = cardOf(photo({ red1Alliance: goal([], 0.4, 'blocked'), red1Neutral: goal(['yellow'], 0.9) }));
  card = sheet.addPin(card, 'red', 'red1Neutral');
  assert.deepEqual(sheet.goalsToCheck(card), ['red1Alliance']);
  assert.equal(sheet.zoneNeedsLook(sheet.approveZone(card, 'red1'), 'red1'), false);
});

test('− on the neighbor checks only the neighbor', () => {
  const card = sheet.removePin(cardOf(photo({ red1Alliance: goal(['red'], 0.4, 'blocked'), red1Neutral: goal(['yellow'], 0.4, 'blocked') })), 'red', 'red1Neutral');
  assert.deepEqual(stackOf(card.state, 'red1Alliance'), []);
  assert.deepEqual(sheet.goalsToCheck(card), ['red1Neutral']);
});

test('photos leave a quadrant counted by hand alone', () => {
  const byHand = ['red', 'yellow', 'blue'].reduce((card, half) => sheet.addPin(card, half, 'red1Neutral'), sheet.newCard());
  const card = sheet.applyPhoto(byHand, photo({ red1Alliance: goal(['red'], 0.95), red1Neutral: goal(['yellow'], 0.95) }), 0);
  assert.deepEqual(countZone(card.state, 'red1'), countZone(byHand.state, 'red1'));
  assert.equal(sheet.zoneNeedsLook(card, 'red1'), false);
});

test('a later photo can warn about a neighbor nobody checked', () => {
  let card = cardOf(photo({ red1Alliance: goal(['red'], 0.9), red1Neutral: goal(['yellow'], 0.9) }));
  card = sheet.addPin(card, 'blue', 'red1Neutral');
  assert.deepEqual(sheet.goalsToCheck(card), []);
  card = sheet.applyPhoto(card, photo({ red1Alliance: goal(['blue'], 0.95), red1Neutral: goal([], 0.95) }), 1);
  assert.deepEqual(stackOf(card.state, 'red1Alliance'), ['red']);
  assert.deepEqual(sheet.goalsToCheck(card), ['red1Alliance'], "the edited goal was checked, its neighbor wasn't");
});

test('forgetting a photo brings back the one before', () => {
  let card = cardOf(photo({ center: goal(['yellow'], 0.7) }, { red1: toggle('red', 0.7) }), photo({ center: goal(['red'], 0.8) }, { red1: toggle('blue', 0.8) }));
  card = sheet.forgetPhoto(card, 1);
  assert.deepEqual(stackOf(card.state, 'center'), ['yellow']);
  assert.equal(toggleOf(card.state, 'red1'), 'red');
  assert.equal(sheet.zoneNeedsLook(card, 'center'), false, 'nothing disagrees any more');
  assert.deepEqual(sheet.forgetPhoto(card, 0).state, newState());
});

test('turning the field keeps edits but not approvals', () => {
  let card = cardOf(photo({ center: goal(['yellow'], 0.9), blue1Neutral: goal(['red'], 0.9) }, { red1: toggle('red', 0.9), blue1: toggle('red', 0.9) }));
  card = sheet.setStack(card, ['blue'], 'center');
  card = sheet.setToggle(card, 'blue', 'blue1');
  card = sheet.approveToggle(card, 'red1');
  card = sheet.approveZone(card, 'blue1');
  card = sheet.applyPhoto(sheet.forgetPhoto(card, 0),
    photo({ center: goal(['yellow'], 0.9), blue1Neutral: goal(['blue'], 0.9) }, { red1: toggle('yellow', 0.9), blue1: toggle('blue', 0.9) }), 0);
  assert.deepEqual(stackOf(card.state, 'center'), ['blue']);
  assert.equal(toggleOf(card.state, 'blue1'), 'blue');
  // These were only approved, and what was approved belonged to a different part of the field.
  assert.equal(toggleOf(card.state, 'red1'), 'yellow');
  assert.deepEqual(stackOf(card.state, 'blue1Neutral'), ['blue']);
});

test('a red or blue toggle from a photo needs a yes', () => {
  let card = cardOf(photo({}, { red1: toggle('red', 0.95), red2: toggle('blue', 0.95), blue1: toggle('yellow', 0.95) }));
  assert.deepEqual(sheet.togglesToCheck(card), ['red1', 'red2']);
  assert.ok(sheet.openItems(card).includes('2 toggles to check'));
  card = sheet.setToggle(sheet.approveToggle(card, 'red1'), 'yellow', 'red2');
  assert.deepEqual(sheet.togglesToCheck(card), []);
  assert.equal(toggleOf(card.state, 'red1'), 'red');
  const red = photo({}, { red1: toggle('red', 0.95) });
  assert.deepEqual(sheet.togglesToCheck(cardOf(red, red)), ['red1'], "a second photo can't answer it");
  assert.deepEqual(sheet.togglesToCheck(sheet.setToggle(sheet.newCard(), 'red', 'red1')), [], 'set by hand');
});

test('a match that was saved and loaded still combines photos', () => {
  const card = JSON.parse(JSON.stringify(cardOf(center(['yellow'], 0.85))));
  assert.equal(sheet.applyPhoto(card, center(['red'], 0.9), 1).goals.center.note, 'Two photos disagree');
});
