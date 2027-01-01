// Finds the most likely real stack for a column of halves.
//
// Reading each half alone is unreliable, so this only considers stacks that can physically exist:
// every cup hides exactly one of its two halves, and no pin is red/red or blue/blue.
export const SLICES = 20;   // ten pins
const COLORS = ['red', 'blue', 'yellow'], YELLOW = 2, HIDDEN = 3, CLEAR = 4, NAMES = [...COLORS, 'hidden'];

/** What speaks against a stack: having a pin at all, each pin and cup more, ending with a cup that has its dark or its clear half up instead of with a pin, two dark halves in a row, and a black goal that doesn't start with yellow. */
export const COST = { pin: 0.3, more: 2.7, bare: 2, clear: 2, dark: 1, start: 2 };
/** looks[k][i]: how much better half i is explained by red, blue, yellow, a dark cup or an empty clear one than by nothing. */
export const looks = [...NAMES, 'clear'].map(() => new Float64Array(SLICES));
// This runs a few hundred times for each goal, so it works in the same few arrays every time.
const ends = { count: 0, score: new Float64Array(400), shown: new Int32Array(400), path: [], last: new Uint8Array(400), cup: new Uint8Array(400) };

/**
 * Reads the first n halves of `looks`. kind: what goal it is, 'red', 'blue', 'neutral' or 'center'.
 * gain: how much better this reading explains the picture than an empty goal does.
 * margin: how much better this reading is than the best one that would change the points. A single pin looks almost like an
 * empty goal of the same color. Something else tells those apart, see readGoal(), so here they count as the same.
 */
export function decode(n, kind) {
  const own = COLORS.indexOf(kind), neutral = own < 0, points = (shown) => (!neutral && shown === 1 << (5 * own) ? 0 : shown);
  // `shown` counts the visible halves of each color, five bits each, because only those change the points.
  const end = (path, last, cup, score) => {
    const k = ends.count++;
    ends.score[k] = score; ends.path[k] = path; ends.last[k] = last; ends.cup[k] = cup; ends.shown[k] = path.shown + (last === HIDDEN ? 0 : 1 << (5 * last));
  };
  ends.count = 0;
  // Paths grouped by the last half, because that limits what the same pin's other half can be.
  let open = [{ below: null, first: -1, second: -1, score: 0, shown: 0 }];
  for (let i = 0; i < n && open.length; i += 2) {
    const next = [null, null, null, null];
    const keep = (below, first, second, score, shown) => { if (!next[second] || next[second].score < score) next[second] = { below, first, second, score, shown }; };
    for (const path of open) {
      const base = path.score - (i ? COST.more : COST.pin);
      for (let c = 0; c < 3; c++) {
        if (c === path.second && c !== YELLOW) continue;
        const here = base + looks[c][i] - (i === 0 && neutral && c !== YELLOW ? COST.start : 0);
        // Bare pin on top.
        end(path, c, 0, here);
        if (i + 1 >= n) continue;
        // This half shows through the clear side of a cup, so the next one is hidden.
        const cupped = here + looks[HIDDEN][i + 1];
        end(path, c, 1, cupped - COST.bare);
        keep(path, c, HIDDEN, cupped, path.shown + (1 << (5 * c)));
      }
      // This half is hidden. Nothing shows in the clear half above it, or the next pin's lower half does.
      const covered = base + looks[HIDDEN][i] - (path.second === HIDDEN ? COST.dark : 0);
      end(path, HIDDEN, 0, covered - COST.clear + (i + 1 < n ? looks[CLEAR][i + 1] : 0));
      if (i + 1 < n) for (let c = 0; c < 3; c++) keep(path, HIDDEN, c, covered + looks[c][i + 1], path.shown + (1 << (5 * c)));
    }
    open = next.filter((path) => path);
  }

  let best = -1, score = 0, rival = -Infinity;
  for (let k = 0; k < ends.count; k++) if (ends.score[k] > score) { best = k; score = ends.score[k]; }
  const shown = best < 0 ? 0 : points(ends.shown[best]);
  if (shown) rival = 0;
  for (let k = 0; k < ends.count; k++) if (ends.score[k] > rival && points(ends.shown[k]) !== shown) rival = ends.score[k];
  const halves = [];
  if (best >= 0) {
    for (let path = ends.path[best]; path.below; path = path.below) halves.unshift(NAMES[path.first], NAMES[path.second]);
    halves.push(NAMES[ends.last[best]]);
    if (ends.cup[best]) halves.push('hidden');
  }
  return { halves, gain: score, margin: score - rival, shown };
}
