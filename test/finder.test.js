// Finds a made-up field (see scene.js) from all sides, with the phone held in every way, keeps up when it moves, and notices when it's wrong.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FieldCamera } from '../js/core/camera.js';
import { GOALS } from '../js/core/field.js';
import { findField, newTrack, track } from '../js/core/finder.js';
import { newLook, robotMarks, takeLook } from '../js/core/livelook.js';
import { addLook, newMatch, robotsSeen, seenCount, stateOf } from '../js/core/match.js';
import { sharpen } from '../js/core/place.js';
import { sameCount } from '../js/core/scoring.js';
import { cameraAt, film, makeMatch, onScreen } from './scene.js';

const [W, H] = [800, 600], CENTER = { x: 0, y: 0, z: 100 }, ROBOTS = [[330, 330, 'red'], [-420, -150, 'blue'], [1100, 50, 'red'], [-150, -900, 'blue']];
const match = makeMatch(1, { robots: ROBOTS });

/** What a phone sees from somewhere, and where exactly it was. */
function shot(eye, { aim = CENTER, size: [width, height] = [W, H], lens = 0.65, roll = 0, field = match } = {}) {
  const camera = cameraAt(eye, aim, { width, height, lens, roll });
  return { image: film(field, camera, width, height), camera };
}
/** Standing beside the field: in which direction from its middle, how far from the wall, and how high the phone is. */
function beside(degrees, away = 1000, z = 1700) {
  const a = (degrees * Math.PI) / 180, [x, y] = [Math.cos(a), Math.sin(a)], out = (1826 + away) / Math.max(Math.abs(x), Math.abs(y), 0.8);
  return { x: x * out, y: y * out, z };
}
/** The most any goal in the picture is off by, as a share of the picture's longest side. */
function worst(camera, found, { width, height }, x0 = 0) {
  const off = Object.values(GOALS).map(({ x, y }) => [camera.project({ x, y, z: 0 }), found.project({ x, y, z: 0 })])
    .filter(([a]) => a && a.x > x0 && a.y > 0 && a.x < width && a.y < height).map(([a, b]) => (b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity));
  return Math.max(...off) / Math.max(width, height);
}
const LIMIT = 0.016;
/** What the live screen does with one picture that stays the same, until it's sure where the phone is. */
function settle(image, looks = 8) {
  let state = newTrack(), place = null;
  for (let i = 0; i < looks && !place; i++) ({ place, state } = track(state, image));
  return place;
}
const isFound = ({ image, camera }, place, where = '', x0 = 0) => {
  assert.ok(place, `lost ${where}`);
  const off = worst(camera, place.exact, image, x0);
  assert.ok(off < LIMIT, `${where} off by ${off}`);
};

for (const from of [0, 90, 180, 270]) {
  test(`finds the field from ${['the blue side', 'the far side', 'the red side', 'the near side'][from / 90]}, and knows which side that is`, () => {
    for (const more of [0, 30, 60]) { const view = shot(beside(from + more)); isFound(view, settle(view.image), `at ${from + more} degrees`); }
  });
}

test('one picture is enough next to the field', () => {
  const view = shot(beside(250)), found = findField(view.image);
  isFound(view, found);
  assert.ok(Math.hypot(found.position.x - view.camera.position.x, found.position.y - view.camera.position.y) < 700);
});

for (const [name, eye, options] of [
  ['a phone held upright', beside(200), { size: [H, W] }],
  ['a phone leaning to one side', beside(100), { roll: 0.2 }],
  ['a phone leaning far to the other side', beside(290), { roll: -0.45 }],
  ['someone sitting next to the field', beside(330, 1100, 1150), {}],
  ['a camera on a low tripod', beside(210, 900, 520), {}],
  ['the stands', beside(60, 4200, 3300), { lens: 0.9 }],
  ['a camera above the field', { x: 500, y: -900, z: 4300 }, { aim: { x: 0, y: 0, z: 0 }, lens: 0.75 }],
  ['a phone that shows only the red half', beside(270), { aim: { x: -900, y: 0, z: 100 }, lens: 0.8 }],
]) {
  test(`finds it from ${name}`, () => { const view = shot(eye, options); isFound(view, settle(view.image, 16)); });
}

test("people in red and blue around the field don't confuse it", () => {
  const crowd = Array.from({ length: 24 }, (_, i) => { const { x, y } = beside(i * 15, 500 + (i % 3) * 400); return [x, y, i % 2 ? 'red' : 'blue']; });
  for (const degrees of [35, 215]) { const view = shot(beside(degrees), { field: makeMatch(1, { robots: ROBOTS, people: crowd }) }); isFound(view, settle(view.image), `at ${degrees} degrees`); }
});

test('a phone that is held still stays at the same place, look after look', () => {
  const { image } = shot(beside(20)), places = [];
  let state = newTrack(), place;
  for (let i = 0; i < 14; i++) { ({ place, state } = track(state, image)); if (place) places.push(place.position); }
  const spread = Math.max(...places.slice(3).map((p) => Math.hypot(p.x - places[3].x, p.y - places[3].y, p.z - places[3].z)));
  assert.ok(places.length >= 13 && spread < 30, `${places.length} looks, ${spread} mm`);
});

test('still finds it when a third of the picture is covered', () => {
  const view = shot(beside(220)), cut = Math.round(W / 3);
  for (let y = 0; y < H; y++) view.image.data.fill(128, y * W * 4, (y * W + cut) * 4);
  isFound(view, settle(view.image), '', cut + 25);
});

test('finds it in a video on a computer screen', () => {
  // The match only fills the middle of what the phone sees, so its lens seems much wider than it is.
  const { image: from, camera } = shot(beside(280)), w = 1280, h = 720, scale = (h * 0.62) / H, x0 = Math.round((w - W * scale) / 2), y0 = Math.round((h - H * scale) / 2);
  const image = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(24) };
  for (let y = 0; y < H * scale - 1; y++) for (let x = 0; x < W * scale - 1; x++) {
    const at = (Math.floor(y / scale) * W + Math.floor(x / scale)) * 4;
    image.data.set(from.data.subarray(at, at + 4), ((y + y0) * w + x + x0) * 4);
  }
  isFound({ image, camera: new FieldCamera(camera.r1, camera.r2, camera.r3, camera.t, camera.focal * scale, { x: w / 2, y: h / 2 }) }, settle(image));
});

test('a practice field without white tape works too', () => {
  const bare = makeMatch(1, { robots: ROBOTS, tape: false });
  let state = newTrack(), place;
  for (let i = 0; i < 6; i++) {
    const view = shot(beside(200 + i * 3), { field: bare });
    ({ place, state } = track(state, view.image));
    isFound(view, place, `at look ${i}`);
  }
});

test('a dim field and a bright room around it work too', () => {
  const classroom = makeMatch(1, { robots: ROBOTS, room: [200, 197, 194], shade: 0.75 }), dim = makeMatch(1, { robots: ROBOTS, room: [136, 134, 134], shade: 0.6 });
  for (const [field, degrees, roll] of [[classroom, 110, 0], [classroom, 245, 0.45], [classroom, 290, 0], [dim, 110, 0], [dim, 155, 0.45]]) {
    const view = shot(beside(degrees, 1400, 1900), { field, roll });
    isFound(view, settle(view.image), `at ${degrees} degrees`);
  }
});

test('gets the exact place from one that is a bit off', () => {
  const { image, camera } = shot(beside(330)), start = camera.moved([120, -90, 60, 0.012, -0.01, 0.01, 0.02, 0]), { camera: exact } = sharpen(image, start);
  assert.ok(worst(camera, start, image) > 0.016 && worst(camera, exact, image) < 0.008, `off by ${worst(camera, exact, image)}`);
});

test('only the red and blue goals tell a place from the one on the opposite side of the field', () => {
  const { image, camera } = shot(beside(20)), here = sharpen(image, camera), there = sharpen(image, camera.across());
  assert.ok(here.fits > here.twin + 2 && there.fits < there.twin - 2, JSON.stringify([here.fits, here.twin, there.fits, there.twin]));
});

test('reads nothing from a wrong place, and finds the right one again', () => {
  const view = shot(beside(250)), quarterTurn = shot(beside(160)).camera;
  for (const wrong of [view.camera.across(), quarterTurn]) {
    const before = findField(view.image);
    let state = { ...newTrack(), last: { ...before, camera: wrong, exact: wrong, position: wrong.position }, home: wrong.position, lens: { focal: wrong.focal, bend: wrong.bend } }, looks = 0, place = null;
    while (!place && looks++ < 12) ({ place, state } = track(state, view.image));
    isFound(view, place, `after ${looks} looks`);
  }
});

test('says it is lost when there is no field', () => {
  const image = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(128) };
  assert.equal(findField(image), null);
  assert.equal(takeLook(newLook(), image).reading, null);
});

test('follows a phone that turns and walks, and finds the field again after looking away', () => {
  let state = newTrack(), place;
  const look = (image) => ({ place, state } = track(state, image)), nothing = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(128) };
  for (let i = 0; i <= 10; i++) {
    const view = shot(beside(230 + i * 3), { aim: { x: -500 + i * 100, y: 0, z: 100 } });
    look(view.image);
    if (i > 2) isFound(view, place, `at look ${i}`);
  }
  for (let i = 0; i < 4; i++) { look(nothing); assert.equal(place, null); }
  const view = shot(beside(265));
  look(view.image);
  isFound(view, place, 'after looking away');
});

test('live looks fill the match with what is on the field, and nothing is counted twice', () => {
  let state = newLook(), live = newMatch(), reading;
  const pictures = [250, 262].map((degrees) => shot(beside(degrees)).image);
  const look = (times, now) => { for (let i = 0; i < times; i++) for (const image of pictures) { ({ state, reading } = takeLook(state, image)); if (reading) live = addLook(live, reading, now + i * 300); } };
  look(6, 0);
  for (const [id, { value, check }] of Object.entries(live.goals)) if (value && !check) assert.ok(sameCount(value, match.stacks[id]), id);
  for (const [q, { value }] of Object.entries(live.toggles)) if (value) assert.equal(value, match.toggles[q], q);
  // All four toggles and seven goals. One of the other two is behind a robot, and behind the other there's a cup that looks like part of its stack.
  assert.ok(seenCount(live) >= 11, `${seenCount(live)} seen`);
  const before = stateOf(live);
  look(6, 9000);
  const after = stateOf(live);
  // More looks can add a goal that wasn't clear before. What was there stays as it was.
  assert.deepEqual({ ...after, stacks: { ...after.stacks, ...before.stacks } }, after);
  assert.deepEqual({ ...after, stacks: 0 }, { ...before, stacks: 0 });
  for (const [id, stack] of Object.entries(after.stacks)) assert.ok(sameCount(stack, match.stacks[id]), id);
});

for (const [name, degrees, quarter, looks] of [['on its left side', -90, 3, 10], ['on its right side', 90, 1, 16], ['halfway to its right side', 60, 1, 34], ['upside down', 180, 2, 22]]) {
  test(`a phone held ${name} works too, with its rotation locked`, () => {
    const { image } = shot(beside(250), { roll: (degrees * Math.PI) / 180, size: quarter === 2 ? [W, H] : [H, W] });
    let state = newLook(), live = newMatch(), marks = null;
    for (let i = 0; i < looks; i++) {
      const look = takeLook(state, image);
      ({ state } = look);
      if (look.reading) { live = addLook(live, look.reading, i * 300); ({ marks } = look); }
    }
    assert.ok(marks, 'should not be lost');
    assert.equal(marks.quarter, quarter);
    assert.deepEqual([marks.width, marks.height], [W, H]);
    for (const [id, { value, check }] of Object.entries(live.goals)) if (value && !check) assert.ok(sameCount(value, match.stacks[id]), id);
    assert.ok(seenCount(live) >= (degrees === 60 ? 9 : 11), `${seenCount(live)} seen`);
  });
}

test('finds the field on a computer screen too, where everything is pale and the gray floor is bluish and nearly white', () => {
  for (const degrees of [110, 190, 290]) {
    const { image, camera } = shot(beside(degrees, 1400, 2000)), filmed = onScreen(image, { light: [4, 7, 20] });
    assert.equal(settle(filmed, 2), null, 'these colors are too pale to find it');
    let state = newLook(), look;
    for (let i = 0; i < 3 && !look?.reading; i++) { look = takeLook(state, filmed); ({ state } = look); }
    assert.ok(look.reading, `lost at ${degrees} degrees`);
    const off = worst(camera, look.reading.camera, filmed);
    assert.ok(off < LIMIT, `off by ${off}`);
    // From then on it's followed like any other field, and what's on it is read right.
    let live = newMatch();
    for (let i = 0; i < 4; i++) { look = takeLook(state, filmed); ({ state } = look); live = addLook(live, look.reading, i * 300); }
    for (const [id, { value }] of Object.entries(live.goals)) if (value) assert.ok(sameCount(value, match.stacks[id]), `${id} at ${degrees} degrees: ${value}`);
    for (const [q, { value }] of Object.entries(live.toggles)) if (value) assert.equal(value, match.toggles[q], q);
    assert.ok(seenCount(live) >= 10, `${seenCount(live)} seen at ${degrees} degrees`);
  }
});

test('says where to draw on the picture', () => {
  const { image, camera } = shot(beside(250));
  let state = newLook(), live = newMatch(), look;
  for (let i = 0; i < 5; i++) { look = takeLook(state, image); ({ state } = look); live = addLook(live, look.reading, i * 300); }
  const { goals } = look.marks, rim = camera.project({ x: 0, y: 0, z: GOALS.center.height });
  assert.ok(Math.hypot(goals.center.x - rim.x, goals.center.y - rim.y) < W * LIMIT);
  assert.equal(Object.keys(goals).length, 9);
  assert.ok(goals.red2Neutral.tall > goals.blue2Neutral.tall, 'nearer goals are drawn larger');
  // The rings around the robots lie on the floor: wider than tall, and around where the robots stand.
  const rings = robotMarks(live, look.reading.camera), seen = robotsSeen(live);
  assert.ok(seen.length >= 3 && rings.length === seen.length);
  rings.forEach((ring, i) => {
    const at = camera.project({ x: seen[i].x, y: seen[i].y, z: 0 });
    assert.ok(Math.hypot(ring.x - at.x, ring.y - at.y) < W * LIMIT && ring.wide > ring.tall);
  });
});
