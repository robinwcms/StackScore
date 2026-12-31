import assert from 'node:assert/strict';
import { test } from 'node:test';
import { upInPicture } from '../js/live.js';

test('up is toward the top of the picture however the phone is held, on both kinds of phone', () => {
  const c = Math.cos(0.5), s = Math.sin(0.5), near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} is not ${b}`));
  for (const sign of [1, -1]) {
    const g = (x, y, z) => ({ x: x * sign, y: y * sign, z: z * sign });
    near(upInPicture(g(0, c, s), 0), [0, -c, -s]);     // upright, camera pointing down a little
    near(upInPicture(g(c, 0, s), 90), [0, -c, -s]);    // on one side
    near(upInPicture(g(-c, 0, s), 270), [0, -c, -s]);  // on the other side
  }
});
