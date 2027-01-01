// Reads a made-up match (see scene.js) from many sides, and compares with what is really on the field.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAYBE_EMPTY, STEEP, readField } from '../js/core/analyzer.js';
import { GOALS, GOAL_IDS, QUADRANTS, outward, toggleSides } from '../js/core/field.js';
import { addLook, newMatch } from '../js/core/match.js';
import { sameCount } from '../js/core/scoring.js';
import { FACES_OUT, cameraAt, film, makeMatch, onScreen, sideOf } from './scene.js';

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

test('toggles that a lamp has made nearly white are still read', () => {
  const match = makeMatch(2), seen = [];
  for (const step of [0, 3, 6, 9]) {
    const camera = cameraAt(around(step), { x: 0, y: 0, z: 100 }, { width: W, height: H, lens: 0.65 }), image = film(match, camera, W, H), { data } = image;
    // Strong colors go halfway to white here, and black is as dark as in a real picture.
    for (let i = 0; i < data.length; i += 4) {
      const color = [0, 1, 2].map((k) => Math.max(0, (data[i + k] - 50) * 1.24)), high = Math.max(...color), strong = high > 90 && high - Math.min(...color) > 0.45 * high;
      color.forEach((v, k) => { data[i + k] = strong ? (v + 255) / 2 : v; });
    }
    const { toggles } = readField(image, camera);
    for (const q of QUADRANTS) if (toggles[q].confidence >= 0.5) seen.push(toggles[q].color === match.toggles[q]);
  }
  assert.ok(seen.length >= 14 && seen.every((right) => right), `${seen.filter((right) => right).length} right of ${seen.length} read`);
});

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
  // Before each match there is a row of cups behind this goal, with a pin in the middle one. From low down on the other side they show up right above it.
  const row = [[-690, -1700, null], [-600, -1700, 'yellow'], [-510, -1700, null]], match = makeMatch(1, { stacks: { red2Alliance: ['yellow'], blue2Neutral: ['yellow'] }, cups: row });
  const seen = [-350, -250, -150, -50, 50].map((side) => read(match, ...at('red2Alliance', -2400, 800, side)).goals.red2Alliance);
  assert.deepEqual(seen.map(({ halves }) => halves.join()), Array(5).fill('yellow'));
  // Where that row is exactly behind it, a person should look.
  assert.ok(seen.some(({ note }) => note === null) && seen.some(({ note }) => note === 'Colors were hard to read'), seen.map(({ note }) => note).join());
  // People set these rows up by hand, so one can stand a good bit to the side of its goal.
  const aside = makeMatch(1, { stacks: { red2Alliance: ['yellow'] }, cups: row.map(([x, y, pin]) => [x + 110, y, pin]) });
  for (const side of [-480, -400]) for (const high of [900, 1000]) assert.deepEqual(read(aside, ...at('red2Alliance', -2400, high, side)).goals.red2Alliance.halves, ['yellow'], `from ${side}, ${high}`);
  // The same goes for the stack of another goal.
  const tall = ['yellow', 'hidden', 'red', 'hidden', 'yellow', 'hidden', 'blue'], two = makeMatch(1, { stacks: { center: ['yellow'], blue2Alliance: tall } });
  for (const z of [1500, 1700, 1900]) assert.deepEqual(read(two, { x: -1500, y: -3000, z }).goals.center.halves, ['yellow'], `from ${z}`);
  // And nothing can hang in the air above an empty goal.
  assert.deepEqual(read(makeMatch(1, { stacks: { red2Alliance: [null, null, 'blue', 'blue'] } }), ...at('red2Alliance', 1500, 1600)).goals.red2Alliance.halves, []);
});

test('tall stacks are read right when a phone films them from a screen, where everything is pale and may lean', () => {
  const stacks = {
    red2Alliance: ['yellow', ...Array(5).fill(['hidden', 'red']).flat()], red1Alliance: ['hidden', 'yellow', 'yellow', 'hidden', 'hidden', 'yellow', 'yellow', 'hidden', 'yellow'],
    blue1Alliance: ['yellow', 'hidden', 'blue', 'hidden', 'blue', 'hidden', 'blue'], blue2Alliance: ['hidden', 'blue', 'hidden', 'blue', 'hidden', 'blue', 'yellow'],
  };
  const match = makeMatch(1, { stacks, glare: true }), [width, height] = [W, H], wrong = [];
  for (const [id, stack] of Object.entries(stacks)) for (const [away, high, side] of [[2700, 2200, 0], [2500, 1700, 500]]) {
    const camera = cameraAt(...at(id, away, high, side), { width, height, lens: 0.65 }), image = film(match, camera, width, height);
    for (const [lean, tall] of [[0, 1], [0.08, 1.08], [-0.1, 1.05]]) {
      const { halves, confidence } = readField(onScreen(image, { lean, tall }), camera).goals[id];
      if (!sameCount(halves, stack) || confidence < 0.4) wrong.push(`${id} from ${away}, ${high}, leaning ${lean}: ${halves} ${confidence}`);
    }
  }
  assert.ok(wrong.length <= 1, `of 24: ${wrong}`);
});

test("a stack that is taller than the app can count doesn't stop it from reading", () => {
  const match = makeMatch(1, { stacks: { red2Alliance: Array(11).fill(['yellow', 'hidden']).flat() } });
  const [eye, aim] = at('red2Alliance', -3000, 1700), { goals } = read(match, eye, { ...aim, z: 900 }, [W, 1280]);
  assert.ok(goals.red2Alliance.halves.length >= 19, `${goals.red2Alliance.halves.length} halves`);
});

test("a tall stack isn't taken for an empty goal when daylight has washed out its colors", () => {
  const stack = ['hidden', 'washed', 'hidden', 'washed', 'hidden', 'washed'], match = makeMatch(1, { stacks: { red1Alliance: stack } });
  for (const [away, high, side] of [[1900, 1300, 500], [1500, 1600, 0], [2300, 1500, 0]]) {
    const { halves, note, confidence } = read(match, ...at('red1Alliance', away, high, side)).goals.red1Alliance;
    assert.ok(note === 'Colors were hard to read' && (confidence < 0.4 || halves.length >= stack.length), `from ${away}, ${high}: ${halves} ${note} ${confidence}`);
  }
});

test("pins on top that daylight has made nearly white aren't taken for the clear half of an empty cup", () => {
  for (const stack of [['hidden', 'washed', 'washed'], ['hidden', 'yellow', 'hidden', 'blue', 'hidden', 'washed', 'washed'], ['hidden', 'washed', 'hidden', 'washed', 'hidden', 'washed', 'washed']]) {
    const match = makeMatch(1, { stacks: { red1Alliance: stack } });
    for (const [away, high, side] of [[1900, 1300, 500], [1500, 1600, 0], [2300, 1500, 0]]) {
      const { halves, note, confidence } = read(match, ...at('red1Alliance', away, high, side)).goals.red1Alliance;
      assert.ok(note !== null && (confidence < 0.4 || halves.length >= stack.length - 1), `${stack} from ${away}, ${high}: ${halves} ${note} ${confidence}`);
    }
  }
});

test('a red or blue pin alone in a black goal can only be practice, because these goals start with a yellow one', () => {
  const [eye, aim] = at('red2Neutral', 1900, 1300, 500);
  for (const pin of ['red', 'blue', 'yellow']) {
    const { halves, note, confidence } = read(makeMatch(1, { stacks: { red2Neutral: [pin] } }), eye, aim).goals.red2Neutral;
    assert.deepEqual([halves, note, confidence >= 0.4], [[pin], pin === 'yellow' ? null : 'No yellow pin found, but this goal starts with one', true]);
  }
});

test('an empty cup on top with its clear half up is read as a cup, not as a pin', () => {
  const stacks = { center: ['hidden', 'blue', 'hidden'], red1Neutral: ['hidden'], blue2Neutral: ['hidden', 'red', 'hidden'], blue1Neutral: ['hidden', 'yellow', 'hidden', 'blue', 'hidden'], blue2Alliance: ['hidden'] };
  const match = { ...makeMatch(1, { stacks }), loose: [] }, wrong = []; // a pin lying right behind an empty cup looks the same as one in it
  let sure = 0;
  for (const step of STEPS) {
    const { goals } = read(match, around(step));
    for (const [id, stack] of Object.entries(stacks)) {
      const { halves, note } = goals[id] ?? {};
      if (note === null && `${halves}` !== `${stack}`) wrong.push(`${id} from ${step}: ${halves}`);
      if (note === null) sure += 1;
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(sure >= 38, `${sure} of ${12 * 5} stacks`);
});

test('a pin that seems to float above a stack makes its reading unsure', () => {
  const [eye, aim] = at('red2Neutral', 1900, 1300, 500), goal = (cup) => read(makeMatch(1, { stacks: { red2Neutral: ['yellow', cup, 'yellow'] } }), eye, aim).goals.red2Neutral;
  assert.deepEqual([goal('hidden').halves, goal('hidden').note], [['yellow', 'hidden', 'yellow'], null]);
  // The dark half of a cup can look quite light, but it can't be missing.
  const { halves, confidence } = goal('dim');
  assert.ok(sameCount(halves, ['yellow', 'hidden', 'yellow']) && confidence >= 0.4, `${halves} ${confidence}`);
  assert.equal(goal('clear').note, 'Colors were hard to read');
});

test('a goal right behind another one, or behind a robot, is blocked', () => {
  const BLOCKED = 'Something may be blocking this goal';
  const row = read(makeMatch(1, { stacks: { blue1Neutral: ['yellow'], center: ['yellow', 'hidden', 'red'] } }), { x: 3000, y: -1500, z: 1300 }).goals;
  assert.deepEqual([row.blue1Neutral.halves, row.blue1Neutral.note, row.red1Neutral.note, row.red1Neutral.confidence], [['yellow'], null, BLOCKED, 0]);
  const match = makeMatch(1, { stacks: { blue1Alliance: ['blue'] }, robots: [[1500, 750, 'red']] });
  assert.equal(read(match, { x: 3200, y: 1600, z: 1500 }).goals.blue1Alliance.note, BLOCKED);
});

test("a robot that parks in front of a stack doesn't change the pins it hides, but one more on top counts", () => {
  const id = 'blue1Alliance', { x, y } = GOALS[id], views = [[-2600, -2600], [-600, -3600], [-3400, -800]];
  const YELLOW = ['yellow'], TALL = ['yellow', 'hidden', 'yellow', 'hidden', 'yellow'], pinOn = (stack) => [...stack, 'hidden', 'yellow'];
  for (const [stack, near, side, seen] of [[TALL, 300, 'red', views], [YELLOW, 320, 'blue', views.slice(1)]]) for (const [dx, dy] of seen) {
    const away = Math.hypot(dx, dy), robots = [[x + (dx / away) * near, y + (dy / away) * near, side]], camera = cameraAt({ x: x + dx, y: y + dy, z: 1500 }, { x, y, z: 300 }, { width: W, height: H, lens: 0.8 });
    let match = newMatch();
    for (const scene of [{ stack }, { stack, robots }, { stack: pinOn(stack), robots }]) {
      const look = readField(film(makeMatch(1, { stacks: { [id]: scene.stack }, robots: scene.robots }), camera, W, H), camera);
      for (let i = 0; i < 10; i++) match = addLook(match, look, i * 300);
      const shown = `${match.goals[id].value}`, allowed = stack === YELLOW ? [`${YELLOW}`, `${scene.stack}`] : [`${scene.stack}`]; // a short one is often hidden completely
      assert.ok(allowed.includes(shown), `${scene.stack} from ${dx}, ${dy}: ${shown}`);
    }
  }
});

test('a tall stack still counts when the wall hides the goal under it, but it has to be checked', () => {
  const stack = ['yellow', 'hidden', 'red', 'hidden', 'red'], [eye, aim] = at('red2Alliance', 2200, 900, 200), note = (halves) => {
    const goal = read(makeMatch(1, { stacks: { red2Alliance: halves } }), eye, aim).goals.red2Alliance;
    return [sameCount(goal.halves, halves), goal.note];
  };
  assert.deepEqual(note(stack), [true, 'Colors were hard to read']);
  // One pin, with no trace of a goal, could be anything.
  assert.equal(note(['yellow'])[1], 'Something may be blocking this goal');
});
