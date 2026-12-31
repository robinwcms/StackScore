import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { MAYBE_EMPTY, analyze, analyzePhoto } from '../js/core/analyzer.js';
import { sortCorners } from '../js/core/camera.js';
import { applyPhoto, goalsToCheck, newCard } from '../js/core/card.js';
import { GOALS, SIZE } from '../js/core/field.js';
import { describeCorner, nudge } from '../js/core/nudge.js';
import { countHalves } from '../js/core/scoring.js';
import { focalLength35 } from '../js/exif.js';

const file = (name) => readFileSync(new URL(name, import.meta.url));

// A simulated photo (raw pixels) and what the iPhone app read from it.
const app = JSON.parse(file('photo.json'));
const image = { width: app.width, height: app.height, data: new Uint8ClampedArray(gunzipSync(file('photo.rgba.gz'))) };

test('a photo is read exactly as the iPhone app reads it', () => {
  const result = analyze(image, app.corners, app.focal);
  assert.equal(result.orientation, app.orientation);
  for (const [id, goal] of Object.entries(app.goals)) {
    assert.deepEqual([result.goals[id].halves, result.goals[id].note], [goal.halves, goal.note ?? null], id);
    assert.ok(Math.abs(result.goals[id].confidence - goal.confidence) < 1e-6, id);
  }
  for (const [q, toggle] of Object.entries(app.toggles)) {
    assert.deepEqual([result.toggles[q].color, result.toggles[q].note], [toggle.color, toggle.note ?? null], q);
  }
});

test('the corners can be marked in any order', () => {
  const [a, b, c, d] = app.corners;
  assert.deepEqual(analyze(image, [c, a, d, b], app.focal).goals, analyze(image, app.corners, app.focal).goals);
  assert.deepEqual(sortCorners([c, a, d, b]), sortCorners([a, b, c, d]));
});

test('a stack cut off by the edge of the photo is marked, because there may be more of it', () => {
  const top = 180, { width, height, data } = image;
  const cut = analyze({ width, height: height - top, data: data.subarray(top * width * 4) }, app.corners.map((p) => ({ x: p.x, y: p.y - top })), app.focal);
  assert.ok(cut.goals.blue1Neutral.halves.length < app.goals.blue1Neutral.halves.length);
  assert.equal(cut.goals.blue1Neutral.note, 'Partly outside the photo');
});

test('a goal with one pin of its own color, seen from above, may also be empty', () => {
  const { camera } = analyze(image, app.corners, app.focal), photo = { ...image, data: image.data.slice() };
  // Paints one pin on the goal, flat and facing the camera.
  const paint = (id, color) => {
    const { x, y, height } = GOALS[id], eye = camera.position, away = Math.hypot(eye.x - x, eye.y - y), dx = (eye.x - x) / away, dy = (eye.y - y) / away;
    for (let z = height - 10; z < height + SIZE.pinHalfHeight; z += 2) {
      for (let u = -22; u <= 22; u += 2) {
        const p = camera.project({ x: x + dx * 22 - dy * u, y: y + dy * 22 + dx * u, z });
        photo.data.set(color, (Math.floor(p.y) * image.width + Math.floor(p.x)) * 4);
      }
    }
  };
  paint('red2Alliance', [190, 35, 50]);   // 43 degrees down
  paint('blue1Alliance', [20, 120, 190]); // just under 30
  const result = analyze(photo, app.corners, app.focal), { red2Alliance, blue1Alliance } = result.goals;
  assert.deepEqual([red2Alliance.halves, red2Alliance.note], [['red'], MAYBE_EMPTY]);
  assert.deepEqual([blue1Alliance.halves, blue1Alliance.note], [['blue'], null]);
  // Another photo from above would show the same, so it doesn't settle it.
  assert.ok(goalsToCheck(applyPhoto(applyPhoto(newCard(), result, 0), result, 1)).includes('red2Alliance'));
});

test('a photo from a wide, curved lens is read as if it were straight', () => {
  // Bends the photo like such a lens does: what belongs at distance r from the middle shows up at r * (1 + lens * r * r).
  const lens = -0.16, { width, height, data } = image, half = Math.hypot(width, height) / 2, bent = new Uint8ClampedArray(data.length);
  const move = (p, to) => {
    const x = p.x - width / 2, y = p.y - height / 2, r = Math.hypot(x, y) / half, s = to(r) / Math.max(r, 1e-9);
    return { x: width / 2 + x * s, y: height / 2 + y * s };
  };
  const show = (r) => r * (1 + lens * r * r), belongs = (shown) => { let r = shown; for (let i = 0; i < 60; i++) r = shown / (1 + lens * r * r); return r; };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = move({ x: x + 0.5, y: y + 0.5 }, belongs), at = (y * width + x) * 4;
      if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) continue;
      const from = (Math.floor(p.y) * width + Math.floor(p.x)) * 4;
      for (let k = 0; k < 4; k++) bent[at + k] = data[from + k];
    }
  }
  const photo = { width, height, data: bent }, corners = app.corners.map((p) => move(p, show));
  const pins = (goals) => Object.fromEntries(Object.entries(goals).map(([id, goal]) => [id, countHalves(goal.halves)]));
  const result = analyzePhoto(photo, corners, app.focal);
  assert.deepEqual(pins(result.goals), pins(app.goals));
  assert.ok(Math.abs(result.lens - lens) < 0.05, `${result.lens}`);
  // The pictures of the goals are cut out of the photo as it is.
  const { crop } = result.goals.center, middle = move({ x: app.goals.center.crop.x + app.goals.center.crop.width / 2, y: app.goals.center.crop.y + app.goals.center.crop.height / 2 }, show);
  assert.ok(Math.hypot(crop.x + crop.width / 2 - middle.x, crop.y + crop.height / 2 - middle.y) < 6);
  assert.notDeepEqual(pins(analyze(photo, corners, app.focal).goals), pins(app.goals), 'it does need the correction');
});

test('an ordinary photo is read as an ordinary photo', () => {
  const plain = analyze(image, app.corners, app.focal), result = analyzePhoto(image, app.corners, app.focal);
  assert.deepEqual([result.lens, result.goals, result.toggles], [0, plain.goals, plain.toggles]);
});

test("corners that can't be a field are refused", () => {
  assert.equal(analyze(image, Array(4).fill({ x: 300, y: 200 })), null);
  assert.equal(analyze(image, [100, 200, 300, 400].map((x) => ({ x, y: 300 }))), null);
});

test('focal length from Exif', () => {
  const exif = (little) => {
    const buffer = new ArrayBuffer(80), view = new DataView(buffer), start = 16;
    view.setUint32(3, 0x45584946);   // something similar earlier in the file
    view.setUint32(10, 0x45786966);  // "Exif"
    view.setUint16(start, little ? 0x4949 : 0x4d4d);
    view.setUint16(start + 2, 42, little);
    view.setUint32(start + 4, 8, little);
    const entry = (at, tag, type, value) => {
      view.setUint16(start + at, 1, little); view.setUint16(start + at + 2, tag, little); view.setUint16(start + at + 4, type, little);
      view.setUint32(start + at + 6, 1, little);
      if (type === 3) view.setUint16(start + at + 10, value, little); else view.setUint32(start + at + 10, value, little);
    };
    entry(8, 0x8769, 4, 30);
    entry(30, 0xa405, 3, 26);
    return buffer;
  };
  assert.equal(focalLength35(exif(true)), 26);
  assert.equal(focalLength35(exif(false)), 26);
  assert.equal(focalLength35(exif(true).slice(0, 50)), null);
  assert.equal(focalLength35(new ArrayBuffer(0)), null);
  assert.equal(focalLength35(new Uint8Array(500).fill(0x45).buffer), null);
});

test('corner handles move in steps and are described plainly', () => {
  assert.deepEqual(nudge({ x: 0.5, y: 0.5 }, 'up', 0.25), { x: 0.5, y: 0.25 });
  assert.deepEqual(nudge({ x: 1.1, y: 0.5 }, 'right', 0.05), { x: 1.12, y: 0.5 });
  assert.equal(describeCorner({ x: 0.245, y: 0.34 }), '24.5 percent from the left, 34 percent from the top');
  assert.equal(describeCorner({ x: -0.02, y: 1.055 }), '2 percent past the left edge, 5.5 percent past the bottom edge');
});
