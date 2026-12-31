import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { readField } from '../js/core/analyzer.js';
import { FieldCamera } from '../js/core/camera.js';
import { GOALS } from '../js/core/field.js';
import { findField, newTrack, track } from '../js/core/finder.js';
import { newLook, takeLook } from '../js/core/livelook.js';
import { addLook, newMatch, seenCount, stateOf } from '../js/core/match.js';
import { sameCount } from '../js/core/scoring.js';

const file = (name) => readFileSync(new URL(name, import.meta.url));
const app = JSON.parse(file('picture.json')), pixels = gunzipSync(file('picture.rgba.gz')), { width: W, height: H } = app;
const picture = () => ({ width: W, height: H, data: new Uint8ClampedArray(pixels) });
const { r1, r2, r3, t, focal } = app.camera, real = new FieldCamera(r1, r2, r3, t, focal, { x: W / 2, y: H / 2 });

/** The most any goal in the picture is off by, as a share of the picture's longest side. */
function worst(camera, found, { width, height }, x0 = 0) {
  const off = Object.values(GOALS).map(({ x, y }) => [camera.project({ x, y, z: 0 }), found.project({ x, y, z: 0 })])
    .filter(([a]) => a && a.x > x0 && a.y > 0 && a.x < width && a.y < height).map(([a, b]) => (b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity));
  return Math.max(...off) / Math.max(width, height);
}
const LIMIT = 0.025;

/** What the same phone sees after turning toward one spot, zooming and leaning to one side. */
function turned(aim, { zoom = 1, lean = 0, size: [w, h] = [W, H] } = {}) {
  const from = picture(), out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) };
  const rows = [r1, r2, r3], move = [t.x, t.y, t.z], unit = (v) => v.map((n) => n / Math.hypot(...v)), long = focal * zoom;
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], c = Math.cos(lean), s = Math.sin(lean);
  const z = unit(rows.map((r, i) => r.x * aim.x + r.y * aim.y + move[i])), x0 = unit(cross(rows.map((r) => -r.z), z)), y0 = cross(z, x0);
  const x = x0.map((v, i) => c * v + s * y0[i]), y = y0.map((v, i) => c * v - s * x0[i]);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const a = (u - w / 2) / long, b = (v - h / 2) / long, ray = [0, 1, 2].map((i) => x[i] * a + y[i] * b + z[i]);
    const px = Math.round((focal * ray[0]) / ray[2] + W / 2), py = Math.round((focal * ray[1]) / ray[2] + H / 2), at = (v * w + u) * 4;
    const inside = px >= 0 && py >= 0 && px < W && py < H;
    for (let k = 0; k < 3; k++) out.data[at + k] = inside ? from.data[(py * W + px) * 4 + k] : 128;
  }
  const axes = [x, y, z].map((n) => rows.reduce((sum, r, i) => ({ x: sum.x + n[i] * r.x, y: sum.y + n[i] * r.y, z: sum.z + n[i] * r.z }), { x: 0, y: 0, z: 0 }));
  const moved = [x, y, z].map((n) => n.reduce((sum, k, i) => sum + k * move[i], 0));
  return { image: out, camera: new FieldCamera(...axes, { x: moved[0], y: moved[1], z: moved[2] }, long, { x: w / 2, y: h / 2 }) };
}

test('finds the field with nothing but the picture', () => {
  const found = findField(picture());
  assert.ok(found, 'should not be lost');
  assert.ok(worst(real, found.camera, picture()) < LIMIT);
  // Which side is red has to be right too, or every point goes to the wrong alliance.
  assert.ok(Math.hypot(found.position.x - real.position.x, found.position.y - real.position.y) < 700);
});

for (const [name, aim, options] of [
  ['the red part', { x: -900, y: 0 }, { zoom: 1.25 }], ['the blue part', { x: 900, y: 0 }, { zoom: 1.25 }], ['the far part', { x: 0, y: 900 }, { zoom: 1.25 }],
  ['a phone held upright', { x: 0, y: 0 }, { size: [600, 800], zoom: 1.1 }], ['a phone leaning to one side', { x: 0, y: 0 }, { lean: 0.12 }],
]) {
  test(`finds it when it shows ${name}`, () => {
    const { image, camera } = turned(aim, options), found = findField(image);
    assert.ok(found, 'should not be lost');
    assert.ok(worst(camera, found.camera, image) < LIMIT);
  });
}

test('still finds it when a third of the picture is covered', () => {
  const image = picture(), cut = Math.round(W / 3);
  for (let y = 0; y < H; y++) image.data.fill(128, y * W * 4, (y * W + cut) * 4);
  const found = findField(image);
  assert.ok(found, 'should not be lost');
  assert.ok(worst(real, found.camera, image, cut + 25) < LIMIT);
});

test('finds it in a video on a computer screen', () => {
  // The match only fills the middle of what the phone sees, so its lens seems much wider than it is.
  const share = 0.62, from = picture(), w = 1280, h = 720, scale = (h * share) / H, x0 = Math.round((w - W * scale) / 2), y0 = Math.round((h - H * scale) / 2);
  const image = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(24) };
  for (let y = 0; y < H * scale - 1; y++) for (let x = 0; x < W * scale - 1; x++) {
    const at = (Math.floor(y / scale) * W + Math.floor(x / scale)) * 4;
    image.data.set(from.data.subarray(at, at + 4), ((y + y0) * w + x + x0) * 4);
  }
  let state = newTrack(), place = null;
  for (let i = 0; i < 6 && !place; i++) ({ place, state } = track(state, image));
  assert.ok(place, 'should not be lost');
  assert.ok(worst(new FieldCamera(r1, r2, r3, t, focal * scale, { x: w / 2, y: h / 2 }), place.camera, image) < LIMIT);
});

test('says it is lost when there is no field', () => {
  const image = picture();
  image.data.fill(128);
  assert.equal(findField(image), null);
  assert.equal(takeLook(newLook(), image).reading, null);
});

test('follows a turning phone, and finds the field again after looking away', () => {
  let state = newTrack(), place;
  const look = (image) => ({ place, state } = track(state, image)), away = picture();
  away.data.fill(128);
  for (let i = 0; i <= 10; i++) {
    const { image, camera } = turned({ x: -500 + i * 100, y: 0 }, { zoom: 1.1 });
    look(image);
    if (i > 2) assert.ok(place && worst(camera, place.camera, image) < LIMIT, `look ${i}`);
  }
  for (let i = 0; i < 4; i++) { look(away); assert.equal(place, null); }
  look(picture());
  assert.ok(place && worst(real, place.camera, picture()) < LIMIT);
});

test('live looks fill the match with what is on the field, and nothing is counted twice', () => {
  let state = newLook(), match = newMatch(), reading;
  const look = (times, now) => { for (let i = 0; i < times; i++) { ({ state, reading } = takeLook(state, picture())); if (reading) match = addLook(match, reading, now + i * 300); } };
  look(8, 0);
  const { goals } = readField(picture(), real);
  for (const [id, spot] of Object.entries(match.goals)) if (spot.value) assert.ok(sameCount(spot.value, goals[id].halves), id);
  assert.ok(seenCount(match) >= 12);
  const before = JSON.stringify(stateOf(match));
  look(12, 9000);
  assert.equal(JSON.stringify(stateOf(match)), before);
});

for (const [name, lean, quarter] of [['left', -Math.PI / 2, 3], ['right', Math.PI / 2, 1]]) {
  test(`a phone held sideways with its rotation locked works too, turned to the ${name}`, () => {
    const { image } = turned({ x: 0, y: 0 }, { lean, size: [H, W] });
    let state = newLook(), match = newMatch(), marks = null;
    for (let i = 0; i < 14; i++) {
      const look = takeLook(state, image);
      ({ state } = look);
      if (look.reading) { match = addLook(match, look.reading, i * 300); ({ marks } = look); }
    }
    assert.ok(marks, 'should not be lost');
    assert.equal(marks.quarter, quarter);
    assert.deepEqual([marks.width, marks.height], [W, H]);
    for (const [id, goal] of Object.entries(readField(picture(), real).goals)) if (match.goals[id].value) assert.ok(sameCount(match.goals[id].value, goal.halves), id);
    assert.ok(seenCount(match) >= 11, `${seenCount(match)} seen`);
  });
}

test('says where to draw on the picture', () => {
  let state = newLook(), marks;
  for (let i = 0; i < 3; i++) ({ state, marks } = takeLook(state, picture()));
  const { center } = marks.goals, rim = real.project({ x: 0, y: 0, z: GOALS.center.height });
  assert.ok(Math.hypot(center.x - rim.x, center.y - rim.y) < W * LIMIT);
  assert.equal(Object.keys(marks.goals).length, 9);
  assert.ok(marks.goals.red2Neutral.tall > marks.goals.blue1Neutral.tall, 'nearer goals are drawn larger');
});
