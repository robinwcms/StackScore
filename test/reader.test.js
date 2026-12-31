// Reads a made-up match (see scene.js) from many sides, and compares with what is really on the field.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEHIND, MAYBE_EMPTY, STEEP, readField } from '../js/core/analyzer.js';
import { GOALS, GOAL_IDS, QUADRANTS, outward, toggleSides } from '../js/core/field.js';
import { sameCount } from '../js/core/scoring.js';
import { FACES_OUT, cameraAt, film, makeMatch, sideOf } from './scene.js';

const W = 960, H = 720;
const read = (match, eye, aim = { x: 0, y: 0, z: 100 }, size = [W, H]) => {
  const [width, height] = size, camera = cameraAt(eye, aim, { width, height, lens: 0.65 });
  return readField(film(match, camera, width, height), camera);
};
/** A person walking around the field, seen from above: step 0 to 11, like the hours of a clock. */
const around = (step) => {
  const angle = ((step * 30 + 10) * Math.PI) / 180, [x, y] = [Math.cos(angle), Math.sin(angle)], out = 2850 / Math.max(Math.abs(x), Math.abs(y), 0.8);
  return { x: x * out, y: y * out, z: 1750 };
};
const STEPS = Array.from({ length: 12 }, (_, i) => i);
/** Looking at one goal: from how far away, how high, and how far to the side. */
const at = (id, away, z, side = 0) => {
  const { x, y } = GOALS[id], { x: ox, y: oy } = outward[GOALS[id].zone];
  return [{ x: x + ox * away - oy * side, y: y + oy * away + ox * side, z }, { x, y, z: 150 }];
};

test('goals and toggles are read right from every side of the field', () => {
  const match = makeMatch(2), wrong = [];
  let sure = 0;
  for (const step of STEPS) {
    const { goals, toggles } = read(match, around(step));
    for (const [id, { halves, note }] of Object.entries(goals)) {
      if (note === null && !sameCount(halves, match.stacks[id])) wrong.push(`${id} from ${step}: ${halves}`);
      if (note === null) sure += 1;
    }
    for (const q of QUADRANTS) if (toggles[q].color !== match.toggles[q]) wrong.push(`${q} from ${step}: ${toggles[q].color}`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(sure >= 95, `${sure} of ${12 * 9} goals`);
});

for (const quadrant of QUADRANTS) {
  test(`someone outside the field behind ${quadrant} still gets the color that faces into the field`, () => {
    const { x, y } = outward[quadrant];
    for (const color of ['red', 'blue', 'yellow']) {
      const match = makeMatch(3, { toggles: { [quadrant]: color } });
      assert.equal(toggleSides(quadrant, color).outside, FACES_OUT[sideOf(quadrant)][color], 'the order of the colors in Appendix A');
      // From above, where both sides show, and from low down, where only the outer one does.
      for (const [away, high] of [[2700, 1700], [3400, 800], [2500, 600]]) {
        const { toggles } = read(match, { x: x * away - y * 300, y: y * away + x * 300, z: high }, { x: x * 900, y: y * 900, z: 250 }, [640, 480]);
        assert.equal(toggles[quadrant].color, color, `from ${away}, ${high}`);
        assert.ok(toggles[quadrant].confidence > 0.6);
      }
    }
  });
}

test('a stack cut off by the edge of the picture is marked, because there may be more of it', () => {
  const tall = ['yellow', 'hidden', 'red', 'hidden', 'yellow', 'hidden', 'blue'], match = makeMatch(1, { stacks: { red2Neutral: tall } });
  const [eye, aim] = at('red2Neutral', 1900, 1300, 500);
  assert.deepEqual(read(match, eye, aim).goals.red2Neutral.halves, tall);
  const cut = read(match, eye, { ...aim, z: -1000 }).goals.red2Neutral;
  assert.ok(cut.halves.length < tall.length);
  assert.equal(cut.note, 'Partly outside the picture');
});

test("goals that aren't in the picture are left out", () => {
  const { goals } = read(makeMatch(1), ...at('red2Alliance', 700, 900));
  assert.ok(goals.red2Alliance);
  assert.equal(goals.blue1Alliance, undefined);
});

test('one pin in a goal of its own color is told from an empty goal, except from right above', () => {
  const match = makeMatch(1, { stacks: { red1Alliance: ['red'], red2Alliance: [] } });
  for (const [away, high] of [[2300, 1500], [1500, 1600], [1200, 1700]]) {
    const pin = read(match, ...at('red1Alliance', away, high)).goals.red1Alliance, empty = read(match, ...at('red2Alliance', away, high)).goals.red2Alliance;
    assert.deepEqual([pin.halves, pin.note, empty.halves, empty.note], [['red'], null, [], null], `from ${away}, ${high}`);
  }
  assert.equal(read(match, ...at('red2Alliance', 900, 1800)).goals.red2Alliance.note, MAYBE_EMPTY);
});

test('straight from above, the top of a stack hides the rest, so nothing is read', () => {
  const { goals } = read(makeMatch(5), { x: 700, y: 300, z: 4300 }, { x: 0, y: 0, z: 0 });
  assert.deepEqual([goals.center.note, goals.blue1Alliance.note], [STEEP, STEEP]);
});

test('what stands behind a goal is not part of its stack', () => {
  // Before each match there is a row of cups behind this goal. From low down on the other side they show up right above it.
  const cups = [-690, -600, -510].map((x) => [x, -1700, 'yellow']), match = makeMatch(1, { stacks: { red2Alliance: ['yellow'], blue2Neutral: ['yellow'] }, cups });
  assert.equal(read(match, ...at('red2Alliance', -2400, 800, -250)).goals.red2Alliance.note, BEHIND);
  const { halves, note } = read(match, ...at('red2Alliance', -2400, 1200)).goals.red2Alliance;
  assert.deepEqual([halves, note], [['yellow'], null]);
  // And nothing can hang in the air above an empty goal.
  assert.deepEqual(read(makeMatch(1, { stacks: { red2Alliance: [null, null, 'blue', 'blue'] } }), ...at('red2Alliance', 1500, 1600)).goals.red2Alliance.halves, []);
});

test('a goal right behind another one, or behind a robot, is blocked', () => {
  const BLOCKED = 'Something may be blocking this goal';
  const row = read(makeMatch(1, { stacks: { blue1Neutral: ['yellow'], center: ['yellow', 'hidden', 'red'] } }), { x: 3000, y: -1500, z: 1300 }).goals;
  assert.deepEqual([row.blue1Neutral.halves, row.blue1Neutral.note, row.red1Neutral.note, row.red1Neutral.confidence], [['yellow'], null, BLOCKED, 0]);
  const match = makeMatch(1, { stacks: { blue1Alliance: ['blue'] }, robots: [[1500, 750, 'red']] });
  assert.equal(read(match, { x: 3200, y: 1600, z: 1500 }).goals.blue1Alliance.note, BLOCKED);
});
