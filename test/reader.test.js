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

test('in bright light, with washed-out colors and light gray cups, stacks are still read right', () => {
  const wrong = [];
  let right = 0;
  for (const seed of [2, 4]) {
    const match = makeMatch(seed, { glare: true });
    for (const step of STEPS) for (const [id, { halves, note }] of Object.entries(read(match, around(step)).goals)) {
      if (note !== null) continue;
      if (sameCount(halves, match.stacks[id])) right += 1; else wrong.push(`${id} from ${step}: ${halves}`);
    }
  }
  assert.ok(right >= 150 && wrong.length <= 2, `${right} right, wrong: ${wrong}`);
});

test("a toggle is found when it isn't quite where it should be, or partly outside the picture", () => {
  const match = makeMatch(3, { toggles: { red2: 'blue', blue1: 'red', blue2: 'yellow' } }), [width, height] = [W, H];
  // The place of the phone can be off by this much where there is little to go by. The toggle then shows up 90 mm beside where it should be.
  const camera = cameraAt({ x: 300, y: -3000, z: 1700 }, { x: 0, y: 0, z: 100 }, { width, height, lens: 0.65 }), image = film(match, camera, width, height);
  for (const off of [-90, 90]) for (const [q, { color, confidence }] of Object.entries(readField(image, camera.moved([0, 0, off, 0, 0, 0, 0, 0])).toggles)) if (['red2', 'blue2'].includes(q)) assert.ok(color === match.toggles[q] && confidence > 0.5, `${q} ${off} mm off: ${color} ${confidence}`);
  const half = read(match, { x: 500, y: -900, z: 1500 }, { x: 760, y: 900, z: 100 }).toggles.blue1;
  assert.ok(half.color === 'red' && half.confidence > 0.5, JSON.stringify(half));
});

test("people in blue in front of a toggle don't turn it blue", () => {
  const match = makeMatch(3, { toggles: { red2: 'yellow' }, people: [[-330, -2350, 'blue'], [40, -2350, 'blue']] });
  const { color, confidence } = read(match, { x: -230, y: -4600, z: 1900 }, { x: 0, y: -1700, z: 300 }).toggles.red2;
  assert.ok(color === 'yellow' || confidence < 0.5, `${color} ${confidence}`);
});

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
  // Then it either sees that they are behind it, or says that it can't tell.
  const notes = [-350, -250, -150, 0].map((side) => {
    const { halves, note } = read(match, ...at('red2Alliance', -2400, 800, side)).goals.red2Alliance;
    assert.ok(note === BEHIND || halves.join() === 'yellow', `${halves}: ${note}`);
    return note;
  });
  assert.ok(notes.includes(BEHIND) && notes.includes(null), notes.join());
  // And nothing can hang in the air above an empty goal.
  assert.deepEqual(read(makeMatch(1, { stacks: { red2Alliance: [null, null, 'blue', 'blue'] } }), ...at('red2Alliance', 1500, 1600)).goals.red2Alliance.halves, []);
});

test("a tall stack isn't taken for an empty goal when daylight has washed out its colors", () => {
  const match = makeMatch(1, { stacks: { red1Alliance: ['hidden', 'washed', 'hidden', 'washed', 'hidden', 'washed'] } });
  for (const [away, high, side] of [[1900, 1300, 500], [1500, 1600, 0], [2300, 1500, 0]]) {
    const { halves, note, confidence } = read(match, ...at('red1Alliance', away, high, side)).goals.red1Alliance;
    assert.ok(note === 'Colors were hard to read' && confidence < 0.4, `from ${away}, ${high}: ${halves} ${note} ${confidence}`);
  }
});

test('a pin on top is part of the stack only when the cup it stands in looks dark', () => {
  const [eye, aim] = at('red2Neutral', 1900, 1300, 500), note = (cup) => read(makeMatch(1, { stacks: { red2Neutral: ['yellow', cup, 'yellow'] } }), eye, aim).goals.red2Neutral.note;
  assert.deepEqual([note('hidden'), note('dim')], [null, BEHIND]);
});

test('a goal right behind another one, or behind a robot, is blocked', () => {
  const BLOCKED = 'Something may be blocking this goal';
  const row = read(makeMatch(1, { stacks: { blue1Neutral: ['yellow'], center: ['yellow', 'hidden', 'red'] } }), { x: 3000, y: -1500, z: 1300 }).goals;
  assert.deepEqual([row.blue1Neutral.halves, row.blue1Neutral.note, row.red1Neutral.note, row.red1Neutral.confidence], [['yellow'], null, BLOCKED, 0]);
  const match = makeMatch(1, { stacks: { blue1Alliance: ['blue'] }, robots: [[1500, 750, 'red']] });
  assert.equal(read(match, { x: 3200, y: 1600, z: 1500 }).goals.blue1Alliance.note, BLOCKED);
});
