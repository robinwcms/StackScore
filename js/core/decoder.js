// Finds the most likely real stack for a column of slices.
//
// Reading each slice alone is unreliable, so this only considers stacks that can physically exist:
// every cup hides exactly one of its two halves, and no pin is red/red or blue/blue.
import { colorOf } from './colors.js';

export const SLICES = 20;   // ten pins
const COLORS = ['red', 'blue', 'yellow'];
const FLOOR = 0.04;

/**
 * gain: how much better this reading explains the pixels than an empty goal does.
 * margin: how much better this reading is than the best one that would change the points.
 */
export function decode(slices) {
  const n = Math.min(slices.length, SLICES);

  const colored = (i, c) => {
    const s = slices[i];
    if (s.seen < 0.3) return -1.6;
    // Glare on a clear cup washes out part of a half, so 60% coverage counts as full.
    const hit = Math.min(1, s[c] / 0.6), wrong = colorOf(s) - s[c];
    return Math.log(FLOOR + hit * (1 - 0.8 * Math.min(1, wrong * 1.5)));
  };
  const opaque = (i) => {
    const s = slices[i];
    if (s.seen < 0.3) return -1.2;
    return Math.log(FLOOR + (1 - Math.min(1, colorOf(s) / 0.8)) * (0.12 + 0.88 * Math.min(1, s.dark / 0.6)));
  };
  const empty = (i) => {
    const s = slices[i];
    if (s.seen < 0.3) return -0.4;
    return Math.log(FLOOR + 1 - Math.min(1, colorOf(s) / 0.8));
  };

  // Cost of nothing being there from slice i up. Things behind the stack matter less the higher they are.
  const emptyAbove = new Array(n + 2).fill(0);
  for (let i = n - 1; i >= 0; i--) emptyAbove[i] = emptyAbove[i + 1] + 0.4 * empty(i);
  const rest = (i) => {
    if (i >= n) return 0;
    // The first two empty slices count in full: that is where a missed pin would be.
    let total = empty(i);
    if (i + 1 < n) total += 0.7 * empty(i + 1);
    return total + (i + 2 < n ? emptyAbove[i + 2] : 0);
  };

  const nothing = rest(0), finished = [{ halves: [], score: nothing }];
  // Paths grouped by the last visible half, because that limits what the same pin's other half can be.
  let open = [{ halves: [], score: 0 }];
  const pinCost = 0.35, topCupCost = 0.9;
  for (let i = 0; i < n && open.length; i += 2) {
    const next = {};
    const keep = (halves, score) => {
      const key = halves.at(-1);
      if (!next[key] || next[key].score < score) next[key] = { halves, score };
    };
    for (const path of open) {
      const below = path.halves.at(-1), base = path.score - pinCost;
      for (const c of COLORS) {
        if (c === below && c !== 'yellow') continue;
        const here = base + colored(i, c);
        // Bare pin on top.
        finished.push({ halves: [...path.halves, c], score: here + rest(i + 1) });
        if (i + 1 >= n) continue;
        // This half shows through the clear side of a cup, so the next one is hidden.
        const cupped = here + opaque(i + 1), halves = [...path.halves, c, 'hidden'];
        finished.push({ halves, score: cupped - topCupCost + rest(i + 2) });
        keep(halves, cupped);
      }
      if (i + 1 >= n) continue;
      const hidden = base + opaque(i);
      // This half is hidden, and the next pin's lower half shows.
      for (const c of COLORS) keep([...path.halves, 'hidden', c], hidden + colored(i + 1, c));
    }
    open = Object.values(next);
  }

  const visible = (halves) => halves.filter((h) => h !== 'hidden').sort().join();
  let best = finished[0];
  for (const f of finished) if (f.score > best.score) best = f;
  const shown = visible(best.halves);
  let rival = -Infinity;
  for (const f of finished) if (f.score > rival && visible(f.halves) !== shown) rival = f.score;
  return { halves: best.halves, gain: best.score - nothing, margin: best.score - (rival === -Infinity ? -99 : rival) };
}
