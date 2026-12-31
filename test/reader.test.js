import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { MAYBE_EMPTY, readField } from '../js/core/analyzer.js';
import { FieldCamera } from '../js/core/camera.js';
import { GOALS, SIZE } from '../js/core/field.js';

const file = (name) => readFileSync(new URL(name, import.meta.url));

// A simulated picture (raw pixels), where it was taken from, and what the iPhone app read from it.
const app = JSON.parse(file('picture.json')), { width, height } = app;
const image = { width, height, data: new Uint8ClampedArray(gunzipSync(file('picture.rgba.gz'))) };
const cameraAt = (middle) => { const { r1, r2, r3, t, focal } = app.camera; return new FieldCamera(r1, r2, r3, t, focal, middle); };
const camera = cameraAt({ x: width / 2, y: height / 2 });

test('a picture is read exactly as the iPhone app reads it', () => {
  const result = readField(image, camera);
  for (const [id, goal] of Object.entries(app.goals)) {
    assert.deepEqual([result.goals[id].halves, result.goals[id].note], [goal.halves, goal.note ?? null], id);
    assert.ok(Math.abs(result.goals[id].confidence - goal.confidence) < 1e-3, id);
  }
  for (const [q, toggle] of Object.entries(app.toggles)) {
    assert.deepEqual([result.toggles[q].color, result.toggles[q].note], [toggle.color, toggle.note ?? null], q);
  }
});

/** The same picture without the top rows. */
const cutTop = (rows) => readField({ width, height: height - rows, data: image.data.subarray(rows * width * 4) }, cameraAt({ x: width / 2, y: height / 2 - rows }));

test('a stack cut off by the edge of the picture is marked, because there may be more of it', () => {
  const cut = cutTop(180);
  assert.ok(cut.goals.blue1Neutral.halves.length < app.goals.blue1Neutral.halves.length);
  assert.equal(cut.goals.blue1Neutral.note, 'Partly outside the picture');
});

test("goals that aren't in the picture are left out", () => {
  const cut = cutTop(300);
  assert.equal(cut.goals.blue1Neutral, undefined);
  assert.ok(cut.goals.red2Alliance);
});

/** Paints one pin half onto a copy of the picture, flat and facing the camera. level: 0 is right on the goal. */
function paint(target, id, color, level = 0) {
  const { x, y, height: rim } = GOALS[id], eye = camera.position, away = Math.hypot(eye.x - x, eye.y - y), dx = (eye.x - x) / away, dy = (eye.y - y) / away;
  for (let z = rim + level * SIZE.pinHalfHeight - (level ? 0 : 10); z < rim + (level + 1) * SIZE.pinHalfHeight; z += 2) {
    for (let u = -22; u <= 22; u += 2) {
      const p = camera.project({ x: x + dx * 22 - dy * u, y: y + dy * 22 + dx * u, z });
      target.data.set(color, (Math.floor(p.y) * width + Math.floor(p.x)) * 4);
    }
  }
}

test('a goal with one pin of its own color, seen from above, may also be empty', () => {
  const picture = { ...image, data: image.data.slice() };
  paint(picture, 'red2Alliance', [190, 35, 50]);   // 43 degrees down
  paint(picture, 'blue1Alliance', [20, 120, 190]); // just under 30
  const { red2Alliance, blue1Alliance } = readField(picture, camera).goals;
  assert.deepEqual([red2Alliance.halves, red2Alliance.note], [['red'], MAYBE_EMPTY]);
  assert.deepEqual([blue1Alliance.halves, blue1Alliance.note], [['blue'], null]);
});

test("an empty goal isn't believed when there is a pin hanging above it", () => {
  assert.deepEqual(app.goals.red2Alliance.halves, []);
  const picture = { ...image, data: image.data.slice() };
  for (const level of [2, 3]) paint(picture, 'red2Alliance', [20, 120, 190], level);
  const { halves, confidence } = readField(picture, camera).goals.red2Alliance;
  assert.ok(halves.length || confidence < 0.4, `${halves} ${confidence}`);
});
