// Finds the most likely real stack for a column of slices.
//
// Reading each slice alone is unreliable, so this only considers stacks that can physically exist:
// every cup hides exactly one of its two halves, and no pin is red/red or blue/blue.
import { colorOf } from './colors.js';

export const SLICES = 20;   // ten pins
const COLORS = ['red', 'blue', 'yellow'], YELLOW = 2, HIDDEN = 3, NAMES = [...COLORS, 'hidden'];
const FLOOR = 0.04, PIN_COST = 0.35, TOP_CUP_COST = 0.9;

// This runs a few hundred times for each goal, so it works in the same few arrays every time.
const asColor = COLORS.map(() => new Float64Array(SLICES)), asGray = new Float64Array(SLICES), asNothing = new Float64Array(SLICES + 2), nothingAbove = new Float64Array(SLICES + 3);
const ends = { count: 0, score: new Float64Array(300), shown: new Int32Array(300), path: [], last: new Uint8Array(300), cup: new Uint8Array(300) };

/**
 * gain: how much better this reading explains the pixels than an empty goal does.
 * margin: how much better this reading is than the best one that would change the points.
 */
export function decode(slices) {
  const n = Math.min(slices.length, SLICES);
  for (let i = 0; i < n; i++) {
    const s = slices[i], color = colorOf(s);
    if (s.seen < 0.3) { for (const list of asColor) list[i] = -1.6; asGray[i] = -1.2; asNothing[i] = -0.4; continue; }
    // Glare on a clear cup washes out part of a half, so 60% coverage counts as full.
    COLORS.forEach((c, k) => { asColor[k][i] = Math.log(FLOOR + Math.min(1, s[c] / 0.6) * (1 - 0.8 * Math.min(1, (color - s[c]) * 1.5))); });
    asGray[i] = Math.log(FLOOR + (1 - Math.min(1, color / 0.8)) * (0.12 + 0.88 * Math.min(1, s.dark / 0.6)));
    asNothing[i] = Math.log(FLOOR + 1 - Math.min(1, color / 0.8));
  }
  // Cost of nothing being there from slice i up. Things behind the stack matter less the higher they are, but the
  // first two empty slices count more: that is where a missed pin would be.
  asNothing.fill(0, n); nothingAbove.fill(0, n);
  for (let i = n - 1; i >= 0; i--) nothingAbove[i] = nothingAbove[i + 1] + 0.4 * asNothing[i];
  const rest = (i) => (i >= n ? 0 : asNothing[i] + 0.7 * asNothing[i + 1] + nothingAbove[i + 2]);

  // `shown` counts the visible halves of each color, five bits each, because only those change the points.
  const nothing = rest(0), end = (path, last, cup, score) => {
    const k = ends.count++;
    ends.score[k] = score; ends.path[k] = path; ends.last[k] = last; ends.cup[k] = cup; ends.shown[k] = path.shown + (1 << (5 * last));
  };
  ends.count = 0;
  // Paths grouped by the last half, because that limits what the same pin's other half can be.
  let open = [{ below: null, first: -1, second: -1, score: 0, shown: 0 }];
  for (let i = 0; i < n && open.length; i += 2) {
    const next = [null, null, null, null];
    const keep = (below, first, second, score, shown) => { if (!next[second] || next[second].score < score) next[second] = { below, first, second, score, shown }; };
    for (const path of open) {
      const base = path.score - PIN_COST;
      for (let c = 0; c < 3; c++) {
        if (c === path.second && c !== YELLOW) continue;
        const here = base + asColor[c][i];
        // Bare pin on top.
        end(path, c, 0, here + rest(i + 1));
        if (i + 1 >= n) continue;
        // This half shows through the clear side of a cup, so the next one is hidden.
        const cupped = here + asGray[i + 1];
        end(path, c, 1, cupped - TOP_CUP_COST + rest(i + 2));
        keep(path, c, HIDDEN, cupped, path.shown + (1 << (5 * c)));
      }
      if (i + 1 >= n) continue;
      // This half is hidden, and the next pin's lower half shows.
      for (let c = 0; c < 3; c++) keep(path, HIDDEN, c, base + asGray[i] + asColor[c][i + 1], path.shown + (1 << (5 * c)));
    }
    open = next.filter((path) => path);
  }

  let best = -1, score = nothing, rival = -Infinity;
  for (let k = 0; k < ends.count; k++) if (ends.score[k] > score) { best = k; score = ends.score[k]; }
  const shown = best < 0 ? 0 : ends.shown[best];
  if (shown) rival = nothing;
  for (let k = 0; k < ends.count; k++) if (ends.score[k] > rival && ends.shown[k] !== shown) rival = ends.score[k];
  const halves = [];
  if (best >= 0) {
    for (let path = ends.path[best]; path.below; path = path.below) halves.unshift(NAMES[path.first], NAMES[path.second]);
    halves.push(NAMES[ends.last[best]]);
    if (ends.cup[best]) halves.push('hidden');
  }
  return { halves, gain: score - nothing, margin: score - (rival === -Infinity ? -99 : rival) };
}
