// What the picture looks like around a place on the floor, and how much that looks like the middle of a robot.
//
// Every team builds its own robot, so there is no rule for what one looks like. That's why a small neural network learned it from
// pictures of real matches. Its numbers are in robotnet.js.
import { length, vec } from './camera.js';
import { NET } from './robotnet.js';

// It sees 16 by 16 squares of 56 mm, straight from the phone. The lowest ones start 350 mm below the place. There are four numbers for
// each square, and a border of zeros on two sides, so that nothing has to be checked later.
const SIZE = 16, WIDE = 56, LOW = -350, LAYERS = 4;
const grid = (size, layers) => new Float32Array((size + 1) * (size + 1) * layers);
const squares = grid(SIZE, LAYERS), half = grid(SIZE / 2, NET.first.bias.length), quarter = new Float32Array(NET.third.weights.length / NET.third.bias.length);
const mixed = new Float32Array(NET.third.bias.length), answer = new Float32Array(NET.last.bias.length);

/**
 * Each place in `to` comes from 3 by 3 places in `from`, which is twice as wide. line: how many numbers one row of `to` has.
 * Four numbers are worked out side by side, because that's quicker, and the weights are in that order too.
 */
function shrink(from, size, layers, to, line, { bias, weights }) {
  const row = (size + 1) * layers;
  for (let y = 0; y < size / 2; y++) {
    for (let x = 0; x < size / 2; x++) {
      for (let k = 0, w = 0; k < bias.length; k += 4) {
        let a = bias[k], b = bias[k + 1], c = bias[k + 2], d = bias[k + 3];
        for (let r = 0, i = 2 * (y * row + x * layers); r < 3; r++, i += row) {
          for (let j = i; j < i + 3 * layers; j++, w += 4) {
            const v = from[j];
            if (v === 0) continue;
            a += v * weights[w]; b += v * weights[w + 1]; c += v * weights[w + 2]; d += v * weights[w + 3];
          }
        }
        const o = y * line + x * bias.length + k;
        to[o] = Math.max(a, 0); to[o + 1] = Math.max(b, 0); to[o + 2] = Math.max(c, 0); to[o + 3] = Math.max(d, 0);
      }
    }
  }
}

/** Each number in `to` comes from all numbers in `from`. */
function mix(from, to, { bias, weights }, least) {
  for (let k = 0, w = 0; k < to.length; k++) {
    let sum = bias[k];
    for (let j = 0; j < from.length; j++) sum += from[j] * weights[w++];
    to[k] = Math.max(sum, least);
  }
}

export class Spots {
  /** Adds up the colors of everything above and to the left of each pixel. That makes the average of any part of the picture quick. */
  constructor({ width, height, data }, camera, reader) {
    const line = (width + 1) * 4, sums = new Uint32Array(line * (height + 1));
    for (let y = 0, i = 0, s = line + 4; y < height; y++, s += 4) {
      let r = 0, g = 0, b = 0, q = 0;
      for (let x = 0; x < width; x++, i += 4, s += 4) {
        const light = data[i] + 2 * data[i + 1] + data[i + 2];
        r += data[i]; g += data[i + 1]; b += data[i + 2]; q += (light * light) >> 2;
        sums[s] = sums[s - line] + r; sums[s + 1] = sums[s - line + 1] + g; sums[s + 2] = sums[s - line + 2] + b; sums[s + 3] = sums[s - line + 3] + q;
      }
    }
    Object.assign(this, { width, height, camera, sums, line, gain: reader.gain.map((v) => v / reader.floor), floor: reader.floor, eye: camera.position });
  }

  /** Where a place on the floor is in the picture, and the steps of one mm to the right and up there, seen straight from the phone. Null when it's out of view. */
  frame(x, y) {
    const { eye, camera } = this, to = vec(x - eye.x, y - eye.y, -eye.z), far = length(to), flat = Math.hypot(to.x, to.y) || 1;
    const ax = to.y / flat, ay = -to.x / flat, up = [(to.x / flat) * (eye.z / far), (to.y / flat) * (eye.z / far), flat / far];
    const at = (a, b) => camera.project(vec(x + ax * a + up[0] * b, y + ay * a + up[1] * b, up[2] * b)), m = at(0, 0), l = at(-250, 0), r = at(250, 0), d = at(0, -250), u = at(0, 250);
    if (!m || !l || !r || !d || !u) return null;
    return { x: m.x, y: m.y, ax: (r.x - l.x) / 500, ay: (r.y - l.y) / 500, bx: (u.x - d.x) / 500, by: (u.y - d.y) / 500, steep: eye.z / far };
  }

  /** Writes what is around a place to `squares`: how bright each square is next to the floor, two numbers for its color, and how much goes on in it. */
  look({ x, y, ax, ay, bx, by }) {
    const { width, height, sums, line, gain: [gr, gg, gb], floor } = this, side = Math.max(0.5 * WIDE * Math.hypot(ax, ay), 1);
    for (let row = 0, o = 0; row < SIZE; row++, o += LAYERS) {
      const v = LOW + (row + 0.5) * WIDE;
      for (let col = 0; col < SIZE; col++, o += LAYERS) {
        const u = (col - SIZE / 2 + 0.5) * WIDE, px = x + ax * u + bx * v, py = y + ay * u + by * v;
        const left = Math.max(Math.round(px - side), 0), right = Math.min(Math.round(px + side), width), top = Math.max(Math.round(py - side), 0), bottom = Math.min(Math.round(py + side), height);
        const n = (right - left) * (bottom - top);
        if (right <= left || bottom <= top || n < 2 * side * side) { squares.fill(0, o, o + LAYERS); continue; } // most of it is out of view
        const a = top * line + left * 4, b = top * line + right * 4, c = bottom * line + left * 4, d = bottom * line + right * 4;
        const mean = (k) => ((sums[d + k] - sums[b + k] - sums[c + k] + sums[a + k]) >>> 0) / n, red = mean(0), green = mean(1), blue = mean(2);
        const noise = Math.sqrt(Math.max(mean(3) / 4 - ((red + 2 * green + blue) / 4) ** 2, 0)) / floor;
        const r = red * gr, g = green * gg, l = blue * gb, light = (r + 2 * g + l) / 4;
        squares[o] = Math.log((light + 0.1) / 1.1); squares[o + 1] = (r - g) / (light + 0.2); squares[o + 2] = (l - g) / (light + 0.2); squares[o + 3] = Math.sqrt(noise / (light + 0.2));
      }
    }
  }

  /**
   * How much a place looks like the middle of a robot: [above 0 when that's more likely than not, and how far its middle seems to be to the right and behind, in mm].
   * Null when it's out of view. more: three numbers about the floor there, see robotAt() in robots.js.
   */
  judge(x, y, more) {
    const frame = this.frame(x, y);
    if (!frame) return null;
    this.look(frame);
    const { first, second, third, last } = NET, seen = quarter.length - 2 - more.length;
    shrink(squares, SIZE, LAYERS, half, (SIZE / 2 + 1) * first.bias.length, first);
    shrink(half, SIZE / 2, first.bias.length, quarter, (SIZE / 4) * second.bias.length, second);
    quarter[seen] = frame.steep; quarter[seen + 1] = Math.log2(Math.max(WIDE * Math.hypot(frame.ax, frame.ay), 1)) / 4;
    quarter.set(more, seen + 2);
    mix(quarter, mixed, third, 0);
    mix(mixed, answer, last, -Infinity);
    return Array.from(answer);
  }
}
