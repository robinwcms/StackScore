import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gravityIn, upInPicture } from '../js/live.js';

test('up is toward the top of the picture however the phone is held, on both kinds of phone', () => {
  const c = Math.cos(0.5), s = Math.sin(0.5), near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} is not ${b}`));
  for (const sign of [1, -1]) {
    const g = (x, y, z) => ({ x: x * sign, y: y * sign, z: z * sign });
    near(upInPicture(g(0, c, s), 0), [0, -c, -s]);     // upright, camera pointing down a little
    near(upInPicture(g(c, 0, s), 90), [0, -c, -s]);    // on one side
    near(upInPicture(g(-c, 0, s), 270), [0, -c, -s]);  // on the other side
  }
});

test('up is right when the phone is held sideways with its rotation locked', () => {
  // The page doesn't turn along, so the picture lies on its side and up is to the left or right.
  const c = Math.cos(0.5), s = Math.sin(0.5);
  for (const sign of [1, -1]) for (const side of [1, -1]) {
    const up = upInPicture({ x: side * c * sign, y: 0.02, z: s * sign }, 0);
    assert.ok(Math.abs(up[0] - side * c) < 1e-9 && Math.abs(up[2] + s) < 1e-9, `${up}`);
  }
});

test('walking does not tilt what is up, when the phone tells shaking and gravity apart', () => {
  const near = (a, b) => assert.ok(['x', 'y', 'z'].every((k) => Math.abs(a[k] - b[k]) < 1e-9), JSON.stringify(a));
  const gravity = { x: 0, y: -8, z: -5.6 }, shaking = { x: 3, y: 1, z: -2 }, both = { x: 3, y: -7, z: -7.6 };
  near(gravityIn({ accelerationIncludingGravity: both, acceleration: shaking }), gravity);
  // Phones without a gyroscope can't, and a few give the same numbers twice.
  near(gravityIn({ accelerationIncludingGravity: both, acceleration: { x: null, y: null, z: null } }), both);
  near(gravityIn({ accelerationIncludingGravity: both, acceleration: null }), both);
  near(gravityIn({ accelerationIncludingGravity: both, acceleration: both }), both);
  // Computers send one empty event.
  assert.equal(gravityIn({ accelerationIncludingGravity: { x: null, y: null, z: null }, acceleration: null }), null);
});
