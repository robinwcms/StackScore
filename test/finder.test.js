import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { analyze } from '../js/core/analyzer.js';
import { FieldCamera, RIM_CORNERS } from '../js/core/camera.js';
import { GOALS } from '../js/core/field.js';
import { findField, newTrack, track } from '../js/core/finder.js';
import { takeLook } from '../js/core/livelook.js';
import { addLook, mapState, newMap } from '../js/core/livemap.js';
import { sameCount } from '../js/core/scoring.js';

const file = (name) => readFileSync(new URL(name, import.meta.url));
const app = JSON.parse(file('photo.json')), pixels = gunzipSync(file('photo.rgba.gz'));
const photo = () => ({ width: app.width, height: app.height, data: new Uint8ClampedArray(pixels) });
const real = analyze(photo(), app.corners, app.focal).camera;
const up = [real.r1.z, real.r2.z, real.r3.z], options = { up, lenses: [0.85, 1, 1.2].map((k) => k * real.focal) };
/** How far off the goals are, in pixels, for the ones inside x0 to x1. */
const errors = (camera, x0 = 0, x1 = app.width) => Object.values(GOALS).map((g) => [real.project({ x: g.x, y: g.y, z: 0 }), camera.project({ x: g.x, y: g.y, z: 0 })])
  .filter(([a]) => a.x > x0 && a.x < x1 && a.y > 0 && a.y < app.height).map(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y));
const LIMIT = app.width * 0.025;

test('finds the field with no corners marked', () => {
  const found = findField(photo(), options);
  assert.ok(found, 'should not be lost');
  assert.ok(Math.max(...errors(found.camera)) < LIMIT);
  // Which side is red has to be right too, or every point goes to the wrong alliance.
  assert.ok(RIM_CORNERS.every((c) => Math.hypot(found.camera.project(c).x - real.project(c).x, found.camera.project(c).y - real.project(c).y) < LIMIT * 2));
});

/** What the same phone sees after turning toward one spot and zooming in, so most of the field is out of the picture. */
function turned(aim, zoom) {
  const from = photo(), { width: w, height: h } = from, out = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) };
  const rows = [real.r1, real.r2, real.r3], t = [real.t.x, real.t.y, real.t.z], unit = (v) => v.map((n) => n / Math.hypot(...v));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], focal = real.focal * zoom;
  const z = unit(rows.map((r, i) => r.x * aim.x + r.y * aim.y + t[i])), x = unit(cross(rows.map((r) => -r.z), z)), y = cross(z, x);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const a = (u - w / 2) / focal, b = (v - h / 2) / focal, ray = [0, 1, 2].map((i) => x[i] * a + y[i] * b + z[i]);
    const px = Math.round((real.focal * ray[0]) / ray[2] + w / 2), py = Math.round((real.focal * ray[1]) / ray[2] + h / 2), at = (v * w + u) * 4;
    const inside = px >= 0 && py >= 0 && px < w && py < h;
    for (let c = 0; c < 3; c++) out.data[at + c] = inside ? from.data[(py * w + px) * 4 + c] : 128;
  }
  const axes = [x, y, z].map((n) => rows.reduce((s, r, i) => ({ x: s.x + n[i] * r.x, y: s.y + n[i] * r.y, z: s.z + n[i] * r.z }), { x: 0, y: 0, z: 0 }));
  const moved = [x, y, z].map((n) => n.reduce((s, k, i) => s + k * t[i], 0));
  return { image: out, camera: new FieldCamera(...axes, { x: moved[0], y: moved[1], z: moved[2] }, focal, { x: w / 2, y: h / 2 }) };
}

for (const [side, aim] of Object.entries({ red: { x: -900, y: 0 }, blue: { x: 900, y: 0 }, far: { x: 0, y: 900 } })) {
  test(`finds it when the phone only shows the ${side} part`, () => {
    const { image, camera } = turned(aim, 1.5), corners = RIM_CORNERS.map((c) => camera.project(c));
    assert.ok(corners.filter((c) => c.x > 0 && c.y > 0 && c.x < image.width && c.y < image.height).length < 4, 'some corners should be out of the picture');
    const found = findField(image, { up: [camera.r1.z, camera.r2.z, camera.r3.z], lenses: [0.85, 1, 1.2].map((k) => k * camera.focal) });
    assert.ok(found, 'should not be lost');
    const off = Object.values(GOALS).map((g) => [camera.project({ x: g.x, y: g.y, z: 0 }), found.camera.project({ x: g.x, y: g.y, z: 0 })])
      .filter(([a]) => a.x > 0 && a.y > 0 && a.x < image.width && a.y < image.height).map(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y));
    assert.ok(Math.max(...off) < LIMIT, `off by ${off.map(Math.round)}`);
  });
}

test('still finds it when a third of the picture is covered', () => {
  const image = photo(), cut = Math.round(app.width / 3);
  for (let y = 0; y < image.height; y++) image.data.fill(128, y * image.width * 4, (y * image.width + cut) * 4);
  const found = findField(image, options);
  assert.ok(found, 'should not be lost');
  assert.ok(Math.max(...errors(found.camera, cut + 25)) < LIMIT);
});

test('says it is lost when there is no field', () => {
  const image = photo();
  image.data.fill(128);
  assert.equal(findField(image, options), null);
});

test('following gives the same place as searching', () => {
  let state = newTrack(), place = null;
  for (let i = 0; i < 5; i++) ({ place, state } = track(state, photo(), options));
  assert.ok(place?.followed);
  assert.ok(Math.max(...errors(place.camera)) < LIMIT);
});

test('live looks fill the map with what the photo reader reads, and nothing is counted twice', () => {
  let state = newTrack(), map = newMap(), reading;
  for (let i = 0; i < 12; i++) {
    ({ state, reading } = takeLook(state, photo(), options));
    if (reading) map = addLook(map, reading, i * 300);
  }
  const marked = analyze(photo(), app.corners, app.focal).goals;
  for (const [id, spot] of Object.entries(map.goals)) if (spot.value) assert.ok(sameCount(spot.value, marked[id].halves), id);
  assert.ok(Object.values(map.goals).filter((spot) => spot.value).length >= 6);
  const before = JSON.stringify(mapState(map));
  for (let i = 0; i < 12; i++) { ({ state, reading } = takeLook(state, photo(), options)); if (reading) map = addLook(map, reading, 9000 + i * 300); }
  assert.equal(JSON.stringify(mapState(map)), before);
});
