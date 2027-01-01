// The upright strip of the picture above a goal, and what each half of a pin or cup in it looks like.
import { BLUE, DARK, OUTSIDE, PALE, RED, YELLOW } from './colors.js';
import { NET } from './halves.js';

export const COLUMNS = 93, MIDDLE = COLUMNS >> 1, CELL = 5; // mm
/** Where judge() has the numbers of each kind of half. The last one is the clear half of a cup with nothing in it. */
export const KINDS = { red: 0, blue: 1, yellow: 2, hidden: 3, clear: 4 }, ALL = 5;
const ROWS = 400, CELLS = ROWS * COLUMNS, NAMES = ['red', 'blue', 'yellow', 'dark'];
// What is added up over the strip: cells of each tint, cells in the picture, and their color.
const PARTS = 8, SEEN = 4, R = 5, G = 6, B = 7, WIDE = (COLUMNS + 1) * PARTS;
// There is only one strip at a time, so they all use the same arrays. What was worked out for this strip has the number `turn`, or
// `round` when it also depends on what stands behind. Minus that means that it's not in the picture.
const sums = new Float64Array((ROWS + 1) * WIDE), line = new Float64Array(PARTS), known = new Float32Array(CELLS * ALL), judged = new Int32Array(CELLS);
const wide = { half: 3, colors: new Float32Array(CELLS * 3), done: new Int32Array(CELLS) }, narrow = { half: 1, colors: new Float32Array(CELLS * 3), done: new Int32Array(CELLS) };
let turn = 0, round = 0;
/** For each cell, what Strip.judge() says about it. */
export const odds = new Float32Array(CELLS * ALL);

export class Strip {
  /** Rows go from low to high, `rows` of them. cell(row, column, color): the tint there, after writing its color to the last argument. */
  constructor(rows, cell) {
    this.rows = rows; this.explained = false; turn += 1; round += 1;
    const color = [0, 0, 0];
    // Every place holds the sum of all cells below it and to its left. That makes the sum over any part of the strip quick.
    for (let row = 0; row < rows; row++) {
      line.fill(0);
      for (let col = 0, i = (row + 1) * WIDE + PARTS; col < COLUMNS; col++, i += PARTS) {
        const tint = cell(row, col, color);
        if (tint !== OUTSIDE) {
          if (tint < PALE) line[tint] += 1;
          line[SEEN] += 1; line[R] += color[0]; line[G] += color[1]; line[B] += color[2];
        }
        for (let k = 0; k < PARTS; k++) sums[i + k] = sums[i - WIDE + k] + line[k];
      }
    }
  }

  /** Adds these rows and columns to `to`. What lies beside the strip isn't in the picture. */
  add(to, low, high, left, right) {
    const { rows } = this, under = inside(low, rows) * WIDE, over = inside(high + 1, rows) * WIDE, from = inside(left, COLUMNS) * PARTS, end = inside(right + 1, COLUMNS) * PARTS;
    for (let k = 0; k < PARTS; k++) to[k] += sums[over + end + k] - sums[under + end + k] - sums[over + from + k] + sums[under + from + k];
  }

  /** The mean color of these rows and columns, or null outside the picture. */
  mean(low, high, left, right) {
    some.fill(0);
    this.add(some, low, high, left, right);
    return some[SEEN] ? [some[R] / some[SEEN], some[G] / some[SEEN], some[B] / some[SEEN]] : null;
  }

  /** How bright, how red and how yellow ten rows are, from this one up. Returns where `size.colors` has it, or -1 when too little of it is in the picture. */
  color(size, row, col) {
    if (row < 0 || row >= this.rows || col < 0 || col >= COLUMNS) return -1;
    const { half, colors, done } = size, at = row * COLUMNS + col;
    if (done[at] === turn) return at * 3;
    if (done[at] === -turn) return -1;
    const over = inside(row + 10, this.rows) * WIDE, under = row * WIDE, from = inside(col - half, COLUMNS) * PARTS, end = inside(col + half + 1, COLUMNS) * PARTS;
    const sum = (k) => sums[over + end + k] - sums[under + end + k] - sums[over + from + k] + sums[under + from + k], n = sum(SEEN);
    if (n < 4 * (2 * half + 1)) { done[at] = -turn; return -1; }
    const r = sum(R) / n, g = sum(G) / n, b = sum(B) / n, light = (r + g + b) / 3 + 0.1;
    colors[at * 3] = Math.log(light); colors[at * 3 + 1] = (r - g) / light; colors[at * 3 + 2] = ((r + g) / 2 - b) / light;
    done[at] = turn;
    return at * 3;
  }

  /**
   * How likely the ten rows from this one up are the middle of half a pin or cup that is red, blue, yellow, dark or clear, compared to nothing being there.
   * It looks at their color, next to the halves above and below and to what's beside all three. That also works when a phone films a
   * screen, where all colors are pale. Returns where `odds` has the logarithms of all five, or -1 outside the picture.
   */
  judge(row, col) {
    if (row < 0 || row >= this.rows || col < 0 || col >= COLUMNS) return -1;
    const at = row * COLUMNS + col;
    if (judged[at] === round) return at * ALL;
    if (judged[at] === -round) return -1;
    const here = this.color(wide, row, col);
    if (here < 0) { judged[at] = -round; return -1; }
    const { colors: W } = wide, { colors: N } = narrow, near = (up) => { const i = this.color(wide, row + up, col); return i < 0 ? here : i; };
    const above = near(16), below = near(-16), top = near(4), bottom = near(-4);
    for (let k = 0; k < 3; k++) { const v = signs[k] = W[here + k]; signs[3 + k] = v - W[above + k]; signs[6 + k] = v - W[below + k]; signs[9 + k] = W[top + k] - W[bottom + k]; }
    let s = 12;
    for (const [up, out] of BESIDE) {
      const from = up > 0 ? above : up < 0 ? below : here, left = this.color(narrow, row + up, col - out), right = this.color(narrow, row + up, col + out);
      for (let k = 0; k < 3; k++) { const v = W[from + k], a = left < 0 ? v : N[left + k], b = right < 0 ? v : N[right + k]; signs[s + k] = v - (a + b) / 2; if (!up) signs[s + 3 + k] = Math.abs(a - b); }
      s += up ? 3 : 6;
    }
    const { first, second } = NET;
    for (let h = 0, i = 0; h < hidden.length; h++) { let sum = first[i++]; for (let j = 0; j < signs.length; j++) sum += first[i++] * signs[j]; hidden[h] = sum / (1 + Math.abs(sum)); }
    let behind = 0, alike = 0; // how sure it is that something known stands behind here, and how much this looks like it
    for (let k = 0, i = 0; k < ALL; k++) {
      let sum = second[i++];
      for (let h = 0; h < hidden.length; h++) sum += second[i++] * hidden[h];
      odds[at * ALL + k] = sum;
      if (this.explained) { const share = known[at * ALL + k]; behind += share; alike += share * Math.exp(sum); }
    }
    if (behind) {
      // Then that explains it, and it says less about what stands here, whatever color it is.
      const less = Math.log(1 + (alike - behind) * Math.min(1, 0.95 / behind));
      for (let k = 0; k < ALL; k++) odds[at * ALL + k] -= less;
    }
    judged[at] = round;
    return at * ALL;
  }

  /** Something known stands behind, and it explains what these places look like just as well as a pin or cup here does. parts: { half, u, z, tall } in mm, from the middle of the strip and from `low` mm up, see behind.js. */
  explain(parts, low) {
    known.fill(0); round += 1; this.explained = true;
    for (const { half, u, z, tall } of parts) {
      const row = (z + low) / CELL - 5, col = u / CELL + MIDDLE, up = (20 + 0.3 * tall) / CELL, out = 9;
      for (let r = Math.max(0, Math.ceil(row - 2 * up)); r < this.rows && r <= row + 2 * up; r++) {
        for (let c = Math.max(0, Math.ceil(col - 2 * out)); c < COLUMNS && c <= col + 2 * out; c++) {
          const i = (r * COLUMNS + c) * ALL + KINDS[half];
          known[i] = Math.max(known[i], 0.95 * Math.exp(-(((c - col) / out) ** 4) - ((r - row) / up) ** 4));
        }
      }
    }
  }

  /** How much of half a pin or cup is each color. */
  half(row, col) {
    center.fill(0); beside.fill(0);
    this.add(center, row, row + 9, col - 2, col + 2);
    this.add(beside, row, row + 9, col - 17, col - 13); this.add(beside, row, row + 9, col + 13, col + 17);
    const half = { red: center[RED], blue: center[BLUE], yellow: center[YELLOW], dark: center[DARK], seen: center[SEEN] }, at = this.judge(row, col);
    if (half.seen && at >= 0) {
      let all = 1, total = 0;
      for (let k = 0; k < 4; k++) all += Math.exp(odds[at + k]);
      for (let k = 0; k < 4; k++) total += half[NAMES[k]] = Math.max(half[NAMES[k]], (0.8 * Math.exp(odds[at + k]) * half.seen) / all);
      if (total > half.seen) for (const name of NAMES) half[name] *= half.seen / total;
    }
    // Pins and cups are narrow. Color that carries on to both sides is something behind.
    for (let tint = RED; tint <= DARK; tint++) half[NAMES[tint]] *= (1 - (tint === DARK ? 0.6 : 0.8) * Math.max(0, beside[tint] / 100 - 0.25)) / 50;
    half.seen /= 50;
    return half;
  }
}

const inside = (v, most) => (v < 0 ? 0 : v > most ? most : v);
/** What judge() compares with what's beside it: how many rows up, and how many columns to both sides. */
const BESIDE = [[0, 9], [0, 6], [0, 13], [16, 9], [-16, 9], [16, 13], [-16, 13]];
const signs = new Float64Array(NET.first.length / (NET.second.length / ALL - 1) - 1);
const hidden = new Float64Array(NET.second.length / ALL - 1), [center, beside, some] = Array.from({ length: 3 }, () => new Float64Array(PARTS));
