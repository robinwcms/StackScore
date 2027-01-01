// Finds the stack above a goal: where it stands on the strip, and what it's made of.
//
// It grows from the goal up, one half at a time, over every place the next half can be. That also follows a stack that leans, or
// one that looks too tall because the phone films a tilted screen. The best few are then weighed as straight stacks.
import { COST, SLICES, decode, looks } from './decoder.js';
import { SIZE } from './field.js';
import { ALL, CELL, KINDS, MIDDLE, odds } from './strip.js';

const HALF = SIZE.pinHalfHeight, YELLOW = 2, DARK = 3, CLEAR = 4, NO = -1e9;
/** What one half can add to a stack, at the least and at the most, so that none of them decides everything. And what one outside the picture adds. */
const SHARE = 0.6, LEAST = -2.5, MOST = 3, UNSEEN = -1.2;
/** What it costs when a stack isn't right above its goal, by mm squared, and when it leans or looks too tall. */
const ASIDE = 0.0016, UP = 0.001, LEAN = 10, STRETCH = 20;

/** The row where the middle of a half starts. Its middle 60% says what it is. low: how far the strip goes down below the goal's rim. */
const rowOf = (i, { rise, stretch }, low) => Math.trunc(((i + 0.2) * HALF * stretch + rise + low) / CELL);
/** The middle column of a half. */
const columnOf = ({ shift, lean }, i) => awayFromZero((shift + lean * (i + 0.5) * HALF) / CELL) + MIDDLE;
/** Rounds halves away from zero. Math.round sends -2.5 to -2, which would favor one side of a goal. */
export const awayFromZero = (v) => Math.sign(v) * Math.round(Math.abs(v));

/** What speaks for a half of this stack being red, blue, yellow, dark or clear, see Strip.judge(). null outside the picture. */
export function oddsOf(strip, stack, i, low) {
  const at = strip.judge(rowOf(i, stack, low), columnOf(stack, i));
  return at < 0 ? null : odds.subarray(at, at + ALL);
}
/** How much of each half of a stack is each color, up to the highest it could be. */
export const slicesOf = (strip, stack, low) => Array.from({ length: SLICES }, (_, i) => strip.half(rowOf(i, stack, low), columnOf(stack, i)));

const share = (v) => Math.max(LEAST, Math.min(MOST, SHARE * v));
/** What a half at this place adds to a stack, for each kind. */
function weigh(strip, row, col, to) {
  const at = strip.judge(row, col);
  for (let k = 0; k < ALL; k++) to[k] = at < 0 ? UNSEEN : share(odds[at + k]);
}

/**
 * strip: from `low` mm below the goal's rim up. start: how far off the goal itself is, { shift, rise } in mm. wide: when that isn't known.
 * kind: what goal it is, see decode(). Returns what that does, with the stack's place, and how much each half looks like what it is: votes.
 */
export function findStack(strip, start, low, { wide, kind }) {
  const black = kind === 'neutral' || kind === 'center';
  const attempt = (line, upTo) => {
    for (let i = 0; i < upTo; i++) {
      weigh(strip, rowOf(i, line, low), columnOf(line, i), now);
      for (let k = 0; k < ALL; k++) looks[k][i] = now[k];
    }
    const read = decode(upTo, kind), cost = (line.shift - start.shift) ** 2 * ASIDE + Math.min((line.rise - start.rise) ** 2, line.rise ** 2) * UP + Math.abs(line.lean) * LEAN + Math.abs(line.stretch - 1) * STRETCH;
    return { ...read, ...line, value: read.gain - cost };
  };
  const all = [attempt({ shift: start.shift, rise: start.rise, lean: 0, stretch: 1 }, 6)];
  for (const { count, ...line } of grow(strip, start, low, wide, black)) {
    const upTo = Math.min(SLICES, count + 5);
    let one = attempt(line, upTo);
    for (const steps of [{ stretch: 0.03, lean: 0.02, shift: 5, rise: 7 }, { stretch: 0.02, lean: 0.01, shift: 2.5, rise: 3 }]) {
      for (const [name, step] of Object.entries(steps)) for (const by of [-step, step]) {
        const { shift, rise, lean, stretch } = one, next = attempt({ shift, rise, lean, stretch, [name]: one[name] + by }, upTo);
        if (next.value > one.value + 1e-9) one = next;
      }
    }
    all.push(one);
  }
  const best = all.reduce((a, b) => (b.value > a.value ? b : a)), usual = black && `${best.halves}` === 'yellow' ? 1 : 0;
  // Another stack that would give other points may stand a bit differently. But a black goal always has its yellow pin, and most of them have nothing else.
  for (const other of all) if (other.shown !== best.shown && (other.halves.length || !black)) best.margin = Math.min(best.margin, best.value - other.value + usual);
  return { ...best, votes: best.halves.map((half, i) => oddsOf(strip, best, i, low)?.[KINDS[half]] ?? LEAST / SHARE) };
}

// For every half, the places where it can be: steps of 10 mm up and 5 mm to the side, around where it is in a straight stack.
const UPS = 25, SIDES = 45, PLACES = UPS * SIDES, score = new Float32Array(SLICES * PLACES * 4), from = new Int32Array(SLICES * PLACES * 4), now = [0, 0, 0, 0, 0];

/** The most promising stacks, as lines: { shift, rise, lean, stretch, count }. */
function grow(strip, start, low, wide, neutral) {
  const middle = SIDES >> 1, center = UPS >> 1, row0 = Math.round((0.2 * HALF + start.rise + low) / CELL), col0 = Math.round(start.shift / CELL) + MIDDLE, ends = [];
  const level = Math.max(-6, Math.min(6, -Math.round(start.rise / (2 * CELL)))); // where the goal's rim is when only the phone's place is believed
  const base = (i) => row0 + Math.round((HALF / CELL) * i) - 2 * center, side = wide ? 12 : 5;
  let top = 0, lo = 0, hi = 0, left = 0, right = 0; // the part of the last level that is worth going on from
  for (let i = 0; i < SLICES; i++) {
    const here = i * PLACES * 4, back = here - PLACES * 4, shift = i ? base(i) - base(i - 1) : 0, second = i % 2 === 1, cost = second ? 0 : i ? COST.more : COST.pin, odd = i === 0 && neutral ? COST.start : 0;
    const u0 = i ? Math.max(0, Math.ceil((lo * 2 + 14 - shift) / 2)) : center - 6 + Math.min(0, level), u1 = i ? Math.min(UPS - 1, Math.floor((hi * 2 + 19 - shift) / 2)) : center + 6 + Math.max(0, level);
    const v0 = i ? Math.max(0, left - 3) : middle - side, v1 = i ? Math.min(SIDES - 1, right + 3) : middle + side;
    let best = NO;
    for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) {
      const q = here + (u * SIDES + v) * 4;
      // The best way to get here, for each kind of half: m, and where it comes from: f.
      let m0 = NO, m1 = NO, m2 = NO, m3 = NO, f0 = -1, f1 = -1, f2 = -1, f3 = -1;
      if (i === 0) { const a = (u - center) * 2 * CELL, b = (v - middle) * CELL; m0 = m1 = m2 = m3 = -(b * b * ASIDE + Math.min(a * a, (a + start.rise) ** 2) * UP); } else {
        for (let w = lo; w <= hi; w++) {
          const step = shift + 2 * (u - w);
          if (step < 14 || step > 19) continue;
          const off = (step - HALF / CELL) / 1.65, tall = 0.15 * off * off;
          for (let x = Math.max(left, v - 3), last = Math.min(right, v + 3); x <= last; x++) {
            const y = back + (w * SIDES + x) * 4, c = tall + 0.06 * Math.abs(v - x), red = score[y] - c, blue = score[y + 1] - c, yellow = score[y + 2] - c, dark = score[y + 3] - c;
            if (second) { // One half of a cup is dark, and the other one shows a color.
              if (dark > m0) { m0 = dark; f0 = y + 3; }
              if (red > m3) { m3 = red; f3 = y; } if (blue > m3) { m3 = blue; f3 = y + 1; } if (yellow > m3) { m3 = yellow; f3 = y + 2; }
            } else { // No pin is red or blue on both sides.
              if (dark > m0) { m0 = dark; f0 = y + 3; } if (blue > m0) { m0 = blue; f0 = y + 1; } if (yellow > m0) { m0 = yellow; f0 = y + 2; }
              if (dark > m1) { m1 = dark; f1 = y + 3; } if (red > m1) { m1 = red; f1 = y; } if (yellow > m1) { m1 = yellow; f1 = y + 2; }
              if (dark > m2) { m2 = dark; f2 = y + 3; } if (red > m2) { m2 = red; f2 = y; } if (blue > m2) { m2 = blue; f2 = y + 1; } if (yellow > m2) { m2 = yellow; f2 = y + 2; }
              if (dark - COST.dark > m3) { m3 = dark - COST.dark; f3 = y + 3; } if (red > m3) { m3 = red; f3 = y; } if (blue > m3) { m3 = blue; f3 = y + 1; } if (yellow > m3) { m3 = yellow; f3 = y + 2; }
            }
          }
        }
        if (second) { m1 = m2 = m0; f1 = f2 = f0; }
      }
      if (Math.max(m0, m1, m2, m3) < NO / 2) { score[q] = score[q + 1] = score[q + 2] = score[q + 3] = NO; continue; }
      weigh(strip, base(i) + 2 * u, col0 + v - middle, now);
      score[q] = m0 + now[0] - cost - odd; score[q + 1] = m1 + now[1] - cost - odd; score[q + 2] = m2 + now[YELLOW] - cost; score[q + 3] = m3 + now[DARK] - cost;
      from[q] = f0; from[q + 1] = f1; from[q + 2] = f2; from[q + 3] = f3;
      best = Math.max(best, score[q], score[q + 1], score[q + 2], score[q + 3]);
    }
    // A stack can end here, with a pin on top or with a cup. When that has its clear half up, nothing is in there.
    for (let k = second ? DARK : 0; k < 4; k++) {
      const open = k === DARK && !second;
      let value = NO, at = -1;
      for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) {
        const q = here + (u * SIDES + v) * 4 + k;
        if (score[q] + (open ? MOST : 0) <= value) continue;
        const up = open ? strip.judge(base(i) + 2 * u + Math.round(HALF / CELL), col0 + v - middle) : 0, one = score[q] + (open ? (up < 0 ? UNSEEN : share(odds[up + CLEAR])) : 0);
        if (one > value) { value = one; at = q; }
      }
      if (at < 0) continue;
      value -= k < DARK ? 0 : second ? COST.bare : COST.clear; ends.push({ count: i + 1, value, at }); top = Math.max(top, value);
    }
    // Go on from what can still become the best.
    const least = Math.max(best - 5, top - 4);
    let l2 = UPS, h2 = -1, a2 = SIDES, b2 = -1;
    for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) {
      const q = here + (u * SIDES + v) * 4;
      if (Math.max(score[q], score[q + 1], score[q + 2], score[q + 3]) > least) { l2 = Math.min(l2, u); h2 = Math.max(h2, u); a2 = Math.min(a2, v); b2 = Math.max(b2, v); } else score[q] = score[q + 1] = score[q + 2] = score[q + 3] = NO;
    }
    if (h2 < 0) break;
    lo = l2; hi = h2; left = a2; right = b2;
  }
  return ends.sort((a, b) => b.value - a.value).slice(0, 4).map(({ count, at }) => {
    // The straight line closest to all of its halves: how far to the side and how far up they are, by how high they should be.
    let n = 0, z = 0, zz = 0, u = 0, zu = 0, r = 0, zr = 0;
    for (let i = count - 1, q = at; i >= 0; i--) {
      const place = (q - i * PLACES * 4) >> 2, high = (i + 0.5) * HALF, aside = (col0 - MIDDLE + (place % SIDES) - middle) * CELL, up = (base(i) + 2 * Math.trunc(place / SIDES) + 0.5) * CELL - low - (i + 0.2) * HALF;
      n += 1; z += high; zz += high * high; u += aside; zu += high * aside; r += up; zr += high * up; q = from[q];
    }
    const spread = zz - (z * z) / n + (n < 4 ? 3e4 : 0), lean = (zu - (z * u) / n) / spread, more = (zr - (z * r) / n) / spread;
    return { shift: u / n - (lean * z) / n, rise: r / n - (more * z) / n + more * 0.3 * HALF, lean, stretch: 1 + more, count };
  });
}
