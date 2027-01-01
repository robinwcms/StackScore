import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOALS, GOAL_IDS, QUADRANTS, goalsIn, goalsLeftToRight, outward } from '../js/core/field.js';
import { newMatch, stateOf } from '../js/core/match.js';
import { adding, canAddColor, countHalves, endsOpen, removing, score, stackProblem } from '../js/core/scoring.js';

// The stack drawn next to rule SC5 in Game Manual v2.2, bottom to top.
const manualStack = ['hidden', 'yellow', 'red', 'hidden', 'hidden', 'yellow', 'yellow', 'hidden', 'blue', 'hidden', 'red', 'hidden', 'red'];
const build = (...visible) => visible.reduce((stack, half) => adding(half, stack), []);
const match = (changes) => ({ ...stateOf(newMatch()), ...changes });
const totals = (state) => [score(state, 'red').total, score(state, 'blue').total];

test('the example in the manual, for each toggle color', () => {
  const stacks = { blue2Neutral: manualStack };
  assert.deepEqual(totals(match({ stacks })), [15, 5]);
  assert.deepEqual(totals(match({ stacks, toggles: { blue2: 'blue' } })), [15, 35]);
  assert.deepEqual(totals(match({ stacks, toggles: { blue2: 'red' } })), [45, 5]);
});

test('a toggle only controls its own quadrant', () => {
  const stacks = Object.fromEntries(GOAL_IDS.map((id) => [id, ['yellow']]));
  assert.deepEqual(totals(match({ stacks, toggles: { red1: 'red' } })), [20, 0]);
  assert.deepEqual(totals(match({ stacks, toggles: { red1: 'red', blue1: 'red' } })), [40, 0]);
});

test('the center goal follows robots, not toggles', () => {
  const stacks = { center: ['yellow', 'hidden', 'yellow'] }, toggles = Object.fromEntries(QUADRANTS.map((q) => [q, 'red']));
  assert.deepEqual(totals(match({ stacks, toggles })), [0, 0]);
  assert.deepEqual(totals(match({ stacks, toggles, robots: { red: 1, blue: 2 } })), [8, 36]);
  assert.deepEqual(totals(match({ stacks, toggles, robots: { red: 2, blue: 2 } })), [16, 16]);
});

test('autonomous bonus', () => {
  const expected = { notSet: [0, 0], red: [12, 0], blue: [0, 12], tie: [6, 6], noBonus: [0, 0] };
  for (const [autonomous, points] of Object.entries(expected)) assert.deepEqual(totals(match({ autonomous })), points);
});

test('win points add nothing to the match score', () => {
  assert.deepEqual(totals(match({ winPoint: { red: true, blue: true } })), [0, 0]);
});

test('the referee training examples', () => {
  const stacks = { blue2Neutral: build('red', 'red', 'blue'), blue2Alliance: build('yellow', 'yellow', 'yellow', 'blue') };
  assert.deepEqual(totals(match({ stacks, toggles: { blue2: 'red' } })), [40, 10]);
  assert.deepEqual(totals(match({ stacks })), [10, 10]);
  assert.deepEqual(totals(match({ stacks: { center: build('yellow', 'yellow', 'yellow') }, robots: { red: 1, blue: 2 } })), [8, 46]);
});

test('the + and − buttons always leave a stack that can really exist', () => {
  assert.deepEqual(build('red', 'red'), ['red', 'hidden', 'red']);
  assert.deepEqual(adding('blue', ['hidden', 'red']), ['hidden', 'red', 'blue']);
  assert.deepEqual(adding('red', ['hidden', 'red']), ['hidden', 'red', 'hidden', 'red']);
  const colors = ['red', 'blue', 'yellow'];
  for (let round = 0; round < 500; round++) {
    let stack = round % 2 ? [] : ['hidden', 'yellow', 'red', 'hidden', 'blue'];
    for (let i = 0; i < 30; i++) {
      const color = colors[Math.floor(Math.random() * 3)], expected = countHalves(stack), up = Math.random() < 0.5;
      const next = up ? adding(color, stack) : removing(color, stack);
      if (!next) { if (!up) assert.equal(expected[color], 0); continue; }
      expected[color] += up ? 1 : -1;
      stack = next;
      assert.deepEqual(countHalves(stack), expected);
      assert.equal(stackProblem(stack), null, stack.join());
    }
  }
});

test('a pin added to a stack with an empty cup on top goes into that cup', () => {
  // The cup stands with its dark half down, so its clear one is up. The other way around, nothing can be seen in it.
  assert.deepEqual([[], ['hidden'], ['yellow', 'hidden'], ['yellow', 'hidden', 'red', 'hidden'], ['hidden', 'red', 'hidden']].map(endsOpen), [false, true, false, false, true]);
  assert.deepEqual(adding('blue', ['hidden', 'red', 'hidden']), ['hidden', 'red', 'hidden', 'blue']);
});

test('removing the top pin keeps the rest as photographed', () => {
  assert.deepEqual(removing('blue', ['hidden', 'yellow', 'red', 'hidden', 'blue']), ['hidden', 'yellow', 'red']);
  assert.deepEqual(removing('yellow', ['hidden', 'yellow']), []);
  assert.equal(removing('red', ['yellow']), null);
});

test("you can't count more pins than the game has", () => {
  const reds = build(...Array(8).fill('red')), state = match({ stacks: { red1Neutral: reds, red1Alliance: reds, red2Neutral: reds } });
  assert.equal(canAddColor(state, 'red'), false);
  assert.equal(canAddColor(state, 'blue'), true);
});

test('impossible stacks are explained', () => {
  for (const fine of [manualStack, [], ['yellow']]) assert.equal(stackProblem(fine), null);
  for (const wrong of [['hidden', 'red', 'red'], ['hidden', 'hidden', 'red'], ['red', 'yellow']]) assert.ok(stackProblem(wrong));
});

test('goals are on their own side, in the order you see them', () => {
  // The referee course says the blue goal is on the right in Blue Quadrant 2.
  assert.deepEqual(goalsLeftToRight('blue2'), ['blue2Neutral', 'blue2Alliance']);
  assert.deepEqual(goalsLeftToRight('blue1'), ['blue1Alliance', 'blue1Neutral']);
  assert.deepEqual(goalsLeftToRight('red1'), ['red1Alliance', 'red1Neutral']);
  for (const q of QUADRANTS) {
    assert.equal(goalsIn(q).length, 2);
    for (const { x, y } of goalsIn(q).map((id) => GOALS[id])) {
      const out = outward[q];
      assert.ok(x * out.x + y * out.y > Math.abs(x * out.y) + Math.abs(y * out.x));
    }
  }
});
