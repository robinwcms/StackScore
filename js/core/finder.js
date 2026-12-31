// Works out where the phone is from the goals it can see. No corners and no AI model: the goals
// never move, so their colors and spacing are enough. Returns a FieldCamera, like solveCamera().
import { FieldCamera, vec } from './camera.js';
import { GOALS, GOAL_IDS, SIZE } from './field.js';

const RED = 0, BLUE = 1, BLACK = 2;
const SPOTS = GOAL_IDS.map((id) => {
  const { x, y, height, kind } = GOALS[id];
  return { x, y, height, color: kind === 'red' ? RED : kind === 'blue' ? BLUE : BLACK };
});
const LONGEST_SIDE = 640; // the picture is searched at this size, held upright or sideways

// Check points on the front of a goal: [across in mm, share of its height]. Color should be there,
// and shouldn't be at the ones beside it.
const grid = (across, up) => across.flatMap((a) => up.map((h) => [a, h]));
const ON = grid([-50, -25, 0, 25, 50], [0.12, 0.35, 0.6, 0.8]), BESIDE = grid([-165, -140, 140, 165], [0.12, 0.5]);
const QUICK = grid([-30, 30], [0.2, 0.5, 0.8]);

/**
 * image: { width, height, data } like ImageData.
 * up: which way is up in the picture's own axes (x right, y down, z away from the phone), from the motion sensor.
 * lenses: guesses for the lens's focal length, in pixels of this image. Being 10% off is fine.
 * last: the result for the look just before this one, to follow the phone instead of searching everywhere.
 * heights: how high above the floor the phone can be, in mm.
 * Null means lost. Never score a look when it's lost.
 */
export function findField(image, { up, lenses, last = null, heights = [900, 5000] }) {
  const small = shrink(image), scale = small.width / image.width, hard = colorMasks(small), soft = hard.map((m) => blur(m, small));
  const lookWith = (focal) => ({ ...small, focal: focal * scale, level: levelAxes(up), hard, soft, random: dice() });

  if (last) {
    const look = lookWith(last.focal), moved = improve(look, last.pose, [120, 120, 80, 0.06, 0.02, 0.02], 9, 130);
    const found = result(look, moved, image, scale);
    if (found.matched >= 2 && found.matched >= 0.75 * found.inView && Math.abs(turn(moved.pose[YAW] - last.pose[YAW])) < 0.2) return { ...found, followed: true };
  }
  let best = null;
  for (const focal of last ? [last.focal] : lenses) {
    const look = lookWith(focal), first = guesses(look, heights).map((pose) => improve(look, pose, [90, 90, 90, 0.025, 0.015, 0.015], 3, 60)).sort(byScore);
    if (!first.length) continue;
    const tried = first.slice(0, 10).map(({ pose }) => improve(look, pose, [45, 45, 45, 0.012, 0.01, 0.01], 6, 90)).sort(byScore), top = tried[0];
    // The best answer has to beat the best answer from anywhere else by a clear margin.
    const rival = [...tried, ...first].filter(({ pose: p }) => Math.hypot(p[X] - top.pose[X], p[Y] - top.pose[Y]) > 500 || Math.abs(turn(p[YAW] - top.pose[YAW])) > 0.2).sort(byScore)[0];
    const found = { ...result(look, top, image, scale), lead: top.score - (rival?.score ?? 0) };
    if (!best || found.score > best.score) best = found;
  }
  return best && best.matched >= 3 && best.lead >= 0.5 ? best : null;
}

const X = 0, Y = 1, HEIGHT = 2, YAW = 3, PITCH = 4, ROLL = 5; // a pose is a list of these
const byScore = (a, b) => b.score - a.score;
const apartBy = (a, b) => Math.hypot(a[X] - b[X], a[Y] - b[Y], a[HEIGHT] - b[HEIGHT]);

export const newTrack = () => ({ last: null, home: null, lens: null, idea: null, agreed: 0, thin: 0, missed: 0 });

/**
 * Follows the phone from look to look. Give it the state it returned last time.
 * place is null when it's lost or not sure yet, and then nothing may be scored from that look.
 */
export function track(state, image, { up, lenses }) {
  // After a few seconds of being lost, the person may have walked somewhere else.
  const home = state.missed > 15 ? null : state.home, lost = { ...state, home, last: null, thin: 0, missed: state.missed + 1 };
  const heights = home ? [home[HEIGHT] - 700, home[HEIGHT] + 700] : undefined;
  const found = findField(image, { up, lenses: state.lens ? [state.lens] : lenses, last: state.last, heights });
  if (!found) return { place: null, state: { ...lost, idea: null, agreed: 0 } };
  if (found.followed) {
    // Two goals are enough to keep going for a moment, not for long.
    const thin = found.matched < 3 ? state.thin + 1 : 0;
    return thin > 3 ? { place: null, state: lost } : { place: found, state: { ...state, last: found, home: found.pose, thin, missed: 0 } };
  }
  // Nobody can jump across the field, so a new place has to match the old one, be beyond doubt, or be found several times in a row.
  const agreed = state.idea && apartBy(found.pose, state.idea) < 500 ? state.agreed + 1 : 1;
  const sure = (home && apartBy(found.pose, home) < 900) || found.lead >= 1.5 || agreed >= (home ? 6 : 3);
  if (!sure) return { place: null, state: { ...lost, idea: found.pose, agreed } };
  return { place: found, state: { ...newTrack(), last: found, home: found.pose, lens: found.focal } };
}

function result(look, { pose, score }, image, scale) {
  const each = SPOTS.map((spot) => fit(look, pose, rotation(look.level, pose), spot, ON, look.hard, true)).filter((v) => v !== null);
  return { pose, score, focal: look.focal / scale, inView: each.length, matched: each.filter((v) => v > 0.5).length, camera: toCamera(look, pose, image, scale) };
}

// Colors

function shrink({ width, height, data }) {
  const size = Math.min(1, LONGEST_SIDE / Math.max(width, height)), w = Math.round(width * size), h = Math.round(height * size), out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w)), at = (y * w + x) * 3;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) for (let c = 0; c < 3; c++) out[at + c] += data[(v * width + u) * 4 + c];
      const n = (y1 - y0) * (x1 - x0);
      for (let c = 0; c < 3; c++) out[at + c] /= n;
    }
  }
  return { width: w, height: h, pixels: out };
}

/** Red, blue and black areas, judged against the gray floor so the lighting doesn't matter. */
function colorMasks({ width, height, pixels }) {
  const n = width * height, gray = [[], [], []];
  for (let i = Math.floor(n / 4); i < n; i += 5) {
    const r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2], high = Math.max(r, g, b), low = Math.min(r, g, b);
    if (high > 70 && high < 215 && (high - low) / (high + 1) < 0.16) { gray[0].push(r); gray[1].push(g); gray[2].push(b); }
  }
  const floor = gray[0].length > 100 ? gray.map((v) => v.sort((a, b) => a - b)[v.length >> 1]) : [130, 130, 130];
  const masks = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const r = pixels[i * 3] / floor[0], g = pixels[i * 3 + 1] / floor[1], b = pixels[i * 3 + 2] / floor[2];
    if (r > 1.45 * g && r > 1.35 * b && r > 0.55) masks[RED][i] = 1;
    else if (b > 1.35 * r && b >= 0.95 * g && b > 0.5) masks[BLUE][i] = 1;
    else if (Math.max(r, g, b) < 0.55 && Math.max(r, g, b) - Math.min(r, g, b) < 0.22) masks[BLACK][i] = 1;
  }
  return masks;
}

function blur(mask, { width, height }) {
  let from = mask;
  for (const step of [1, width, 1, width]) {
    const to = new Float32Array(from.length);
    for (let i = 0; i < from.length; i++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) sum += from[i + k * step] ?? 0;
      to[i] = sum / 5;
    }
    from = to;
  }
  return from;
}

/** The bottom middle of each colored area that could be a goal. */
function blobs(mask, { width, height }) {
  const n = width * height, open = new Uint8Array(n), seen = new Uint8Array(n), found = [], stack = [];
  // Drop specks: keep pixels with most of their neighbors.
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    if (!mask[i]) continue;
    let around = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) around += mask[i + v * width + u];
    if (around >= 7) open[i] = 1;
  }
  for (let start = 0; start < n; start++) {
    if (!open[start] || seen[start]) continue;
    const area = [];
    let x0 = width, x1 = 0, y0 = height, y1 = 0;
    stack.push(start); seen[start] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % width, y = (i - x) / width;
      area.push(i);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const j of [i - 1, i + 1, i - width, i + width]) if (open[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
    const w = x1 - x0 + 3, h = y1 - y0 + 3;
    if (area.length < 15 || w < 5 || w > 128) continue;
    const foot = y1 - Math.max(3, 0.2 * Math.min(h, w * 1.2)), low = area.filter((i) => Math.floor(i / width) >= foot);
    found.push({ x: low.reduce((s, i) => s + (i % width), 0) / low.length, y: y1 + 1, rank: (area.length / (w * h)) * Math.min(w, 60) });
  }
  return found.sort((a, b) => b.rank - a.rank).slice(0, 26);
}

// Where the phone could be

/** right, ahead and up of a phone held level, in the picture's axes. */
function levelAxes(up) {
  const l = Math.hypot(...up), u = up.map((v) => v / l), f = [-u[0] * u[2], -u[1] * u[2], 1 - u[2] * u[2]], m = Math.hypot(...f), a = f.map((v) => v / m);
  return { right: [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]], ahead: a, up: u };
}

/** Any two goals, seen from above, give one possible place for the phone. */
function guesses(look, [lowest, highest]) {
  const { right, ahead, up } = look.level, wall = SIZE.rimHalfWidth, found = [];
  const seen = look.hard.map((mask) => blobs(mask, look).flatMap(({ x, y }) => {
    const ray = [(x - look.width / 2) / look.focal, (y - look.height / 2) / look.focal, 1], along = (axis) => ray[0] * axis[0] + ray[1] * axis[1] + ray[2] * axis[2];
    const down = -along(up);
    return down > 0.08 ? [{ x: along(right) / down, y: along(ahead) / down }] : [];
  }));
  for (const a of SPOTS) for (const b of SPOTS) {
    if (a === b) continue;
    const gx = b.x - a.x, gy = b.y - a.y;
    for (const p of seen[a.color]) for (const q of seen[b.color]) {
      const dx = q.x - p.x, dy = q.y - p.y, d = dx * dx + dy * dy;
      if (d < 0.0144) continue;
      const c = (gx * dx + gy * dy) / d, s = (gy * dx - gx * dy) / d, height = Math.hypot(c, s);
      if (height < lowest || height > highest) continue;
      const x = a.x - (c * p.x - s * p.y), y = a.y - (s * p.x + c * p.y), out = Math.max(Math.abs(x), Math.abs(y));
      if (out < wall - 200 || out > wall + 4500) continue;
      const pose = [x, y, height, Math.atan2(s, c), 0, 0];
      found.push({ pose, score: total(look, pose, QUICK, look.hard, false) });
    }
  }
  const best = found.sort(byScore).slice(0, 1200).map(({ pose }) => ({ pose, score: total(look, pose, ON, look.hard, true) })).sort(byScore);
  const apart = [];
  for (const { pose } of best) {
    if (apart.every((p) => Math.hypot(p[X] - pose[X], p[Y] - pose[Y]) > 120 || Math.abs(turn(p[YAW] - pose[YAW])) > 0.05)) apart.push(pose);
    if (apart.length === 40) break;
  }
  return apart;
}

/** Small random moves, keeping any that fit the picture better. */
function improve(look, from, steps, rounds, tries) {
  let pose = from, score = total(look, pose, ON, look.soft, true);
  for (let round = 0; round < rounds; round++) {
    const center = pose, size = 0.7 ** round;
    for (let i = 0; i < tries; i++) {
      const next = center.map((v, k) => v + look.random() * steps[k] * size);
      for (const k of [PITCH, ROLL]) next[k] = Math.min(0.05, Math.max(-0.05, next[k])); // the sensor is never far off
      const value = total(look, next, ON, look.soft, true);
      if (value > score) { pose = next; score = value; }
    }
  }
  return { pose, score: (score + total(look, pose, ON, look.hard, true)) / 2 };
}

// How well a place explains the picture

function total(look, pose, points, masks, sides) {
  const view = rotation(look.level, pose);
  let sum = 0;
  for (const spot of SPOTS) {
    const v = fit(look, pose, view, spot, points, masks, sides);
    if (v !== null) sum += Math.min(1, Math.max(-0.2, v)) - 0.38;
  }
  return sum;
}

/** 1 when a goal's own color is exactly where it should be. Null when it's outside the picture. */
function fit(look, pose, view, spot, points, masks, sides) {
  const dx = pose[X] - spot.x, dy = pose[Y] - spot.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, mask = masks[spot.color];
  const at = (across, share) => {
    const x = spot.x + ux * 72 - uy * across - pose[X], y = spot.y + uy * 72 + ux * across - pose[Y], z = spot.height * share - pose[HEIGHT];
    const depth = view[6] * x + view[7] * y + view[8] * z;
    if (depth < 100) return -1;
    const u = Math.floor((look.focal * (view[0] * x + view[1] * y + view[2] * z)) / depth + look.width / 2);
    const v = Math.floor((look.focal * (view[3] * x + view[4] * y + view[5] * z)) / depth + look.height / 2);
    return u < 0 || v < 0 || u >= look.width || v >= look.height ? -1 : v * look.width + u;
  };
  let inside = 0;
  for (const [across, share] of points) {
    const i = at(across, share);
    if (i < 0) return null;
    inside += mask[i];
  }
  let beside = 0, n = 0;
  if (sides) for (const [across, share] of BESIDE) { const i = at(across, share); if (i >= 0) { beside += mask[i]; n++; } }
  return inside / points.length - (n ? (0.55 * beside) / n : 0);
}

/** Field to picture axes, row by row. */
function rotation({ right, ahead, up }, pose) {
  const c = Math.cos(pose[YAW]), s = Math.sin(pose[YAW]), cp = Math.cos(pose[PITCH]), sp = Math.sin(pose[PITCH]), cr = Math.cos(pose[ROLL]), sr = Math.sin(pose[ROLL]);
  // Turn, then the small corrections to what the motion sensor said.
  const a = [[c, s, 0], [-s * cp, c * cp, -sp], [-s * sp, c * sp, cp]];
  const b = [0, 1, 2].map((k) => [cr * a[0][k] - sr * a[2][k], a[1][k], sr * a[0][k] + cr * a[2][k]]);
  return [0, 1, 2].flatMap((row) => [0, 1, 2].map((k) => right[row] * b[k][0] + ahead[row] * b[k][1] + up[row] * b[k][2]));
}

function toCamera(look, pose, image, scale) {
  const m = rotation(look.level, pose), t = [0, 3, 6].map((r) => -(m[r] * pose[X] + m[r + 1] * pose[Y] + m[r + 2] * pose[HEIGHT]));
  return new FieldCamera(vec(m[0], m[1], m[2]), vec(m[3], m[4], m[5]), vec(m[6], m[7], m[8]), vec(...t), look.focal / scale, { x: image.width / 2, y: image.height / 2 });
}

const turn = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Bell-shaped random numbers that are the same every time, so a picture always gives the same answer. */
function dice(seed = 1) {
  const next = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}
