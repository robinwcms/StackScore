// The upright strip of the picture above a goal, and what each half of a pin or cup in it looks like.
import { BLUE, DARK, OUTSIDE, PALE, RED, YELLOW } from './colors.js';

const NAMES = ['red', 'blue', 'yellow', 'dark'];
// What is added up over the strip: cells of each tint, cells in the picture, and their color.
const PARTS = 8, SEEN = 4, R = 5, G = 6, B = 7;

export class Strip {
  /** Rows go from low to high. */
  constructor(rows, columns) {
    this.rows = rows; this.columns = columns; this.wide = (columns + 1) * PARTS;
    // Every place holds the sum of all cells below it and to its left. That makes the sum over any part of the strip quick.
    this.sums = new Float64Array((rows + 1) * this.wide);
    this.line = new Float64Array(PARTS);
  }

  /** Fills in the next row. cell(col): the tint there, after writing its color to the second argument. */
  fill(row, cell) {
    const { sums, wide, line } = this, color = [0, 0, 0];
    line.fill(0);
    for (let col = 0, i = (row + 1) * wide + PARTS; col < this.columns; col++, i += PARTS) {
      const tint = cell(col, color);
      if (tint !== OUTSIDE) {
        if (tint < PALE) line[tint] += 1;
        line[SEEN] += 1; line[R] += color[0]; line[G] += color[1]; line[B] += color[2];
      }
      for (let k = 0; k < PARTS; k++) sums[i + k] = sums[i - wide + k] + line[k];
    }
  }

  /** Adds these rows and columns to `to`. What lies beside the strip isn't in the picture. */
  add(to, low, high, left, right) {
    const { sums, rows, columns, wide } = this;
    const under = inside(low, rows) * wide, over = inside(high + 1, rows) * wide, from = inside(left, columns) * PARTS, end = inside(right + 1, columns) * PARTS;
    for (let k = 0; k < PARTS; k++) to[k] += sums[over + end + k] - sums[under + end + k] - sums[over + from + k] + sums[under + from + k];
  }

  /** How much of half a pin or cup is each color. low and high: its rows. middle: its column. */
  half(low, high, middle) {
    center.fill(0); left.fill(0); right.fill(0); beside.fill(0);
    this.add(center, low, high, middle - 2, middle + 2);
    this.add(left, low, high, middle - 14, middle - 11); this.add(right, low, high, middle + 11, middle + 14);
    this.add(beside, low, high, middle - 17, middle - 13); this.add(beside, low, high, middle + 13, middle + 17);
    const half = { red: center[RED], blue: center[BLUE], yellow: center[YELLOW], dark: center[DARK], seen: center[SEEN] }, cells = (high - low + 1) * 5;
    if (half.seen) addPale(half);
    // Pins and cups are narrow. Color that carries on to both sides is something behind.
    for (let tint = RED; tint <= DARK; tint++) half[NAMES[tint]] *= (1 - (tint === DARK ? 0.6 : 0.8) * Math.max(0, beside[tint] / (2 * cells) - 0.25)) / cells;
    half.seen /= cells;
    return half;
  }
}

const inside = (v, most) => (v < 0 ? 0 : v > most ? most : v);

// This is worked out a few thousand times for each goal, so it always uses the same few arrays.
const [center, left, right, beside] = Array.from({ length: 4 }, () => new Float64Array(PARTS));

/**
 * Seen through the clear half of a cup, a color is pale, and in bright light a gray cup is hardly darker than the floor. Pixel
 * by pixel that's easy to miss, but the average color of the whole half still tells them apart.
 *
 * For each color, the odds that a half is that color and not just the background are e to the power of a sum: these numbers
 * times the ones in `signs`. They were fitted to 5,008 halves of real stacks and what is around them, in 89 pictures of
 * 64 matches and practices.
 */
const FIT = [
  [-0.76, -2.27, 9.7, -2.77, -0.35, 1.03, -5, -6.97, -1.42, -0.15, 4.01, -3.32, 3.95, -2.08, -4.37], // red
  [-0.14, -3.21, 2.65, 4.77, 0.2, 11.94, -4.77, -8.34, -2.99, -0.05, -0.09, 2.91, 3.3, 3.96, -4.87], // blue
  [0.42, -1.22, 1.7, -2.18, 9.03, -0.02, -4.61, -6.57, -2.75, 0.29, -3.32, -0.81, 8.54, -2.29, -5.61], // yellow
  [-6.32, -4.68, 0.36, 2.29, 0.15, -0.44, -5.56, -7.9, -2.36, -4.03, -1.02, 5.58, 7.42, -5.01, -3.49], // dark
];
const signs = new Float64Array(15), odds = new Float64Array(4);

// Of the average color of part of the strip. Brightness: 1 is as bright as the floor. Warmth: how red it is, and not blue or green. Gold: how yellow it is, and not blue.
const brightness = (part) => (part[R] + part[G] + part[B]) / 3 / part[SEEN];
const warmth = (part) => (part[R] - part[G]) / part[SEEN] / (brightness(part) + 0.1);
const goldness = (part) => ((part[R] + part[G]) / 2 - part[B]) / part[SEEN] / (brightness(part) + 0.1);
const up = (v) => (v > 0 ? v : 0);

function addPale(half) {
  const light = Math.log(brightness(center) + 0.1), warm = warmth(center), gold = goldness(center);
  // Against what's on both sides of it.
  const l = left[SEEN] ? left : right[SEEN] ? right : center, r = right[SEEN] ? right : l;
  const lighter = light - Math.log(Math.min(brightness(l), brightness(r)) + 0.1), warmer = warm - (warmth(l) + warmth(r)) / 2, golder = gold - (goldness(l) + goldness(r)) / 2;
  signs[0] = light; signs[1] = light * light;
  signs[2] = up(warm); signs[3] = up(-warm); signs[4] = up(gold); signs[5] = up(-gold);
  signs[6] = warm * warm; signs[7] = gold * gold; signs[8] = warm * gold;
  signs[9] = lighter; signs[10] = up(warmer); signs[11] = up(-warmer); signs[12] = up(golder); signs[13] = up(-golder);
  signs[14] = 1;
  let all = 1, total = 0;
  for (let i = 0; i < 4; i++) {
    let sum = 0;
    for (let j = 0; j < 15; j++) sum += signs[j] * FIT[i][j];
    all += odds[i] = Math.exp(sum);
  }
  for (let i = 0; i < 4; i++) total += half[NAMES[i]] = Math.max(half[NAMES[i]], (0.8 * odds[i] * half.seen) / all);
  if (total > half.seen) for (const name of NAMES) half[name] *= half.seen / total;
}
