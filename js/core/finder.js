// Works out where the phone is from what it can see. It needs no corners, no motion sensor and no AI
// model: the goals never move, so their colors and spacing are enough. The toggles on the walls, the
// gray floor and its white tape help when only a few goals are in the picture.
import { FieldCamera, solve, vec } from './camera.js';
import { GOALS, GOAL_IDS, QUADRANTS, SIZE, outward } from './field.js';
import { sharpen } from './place.js';

const RED = 0, BLUE = 1, BLACK = 2, ANY = 3, GRAY = 4, TAPE = 5; // ANY is red, blue or yellow, GRAY is the floor, and TAPE a thin white line
/**
 * Where a goal stands, and its color. This is a class because Chrome handles all plain objects that start with x and y as one
 * kind, and gives up on fast code for the search when a later one holds another sort of number. That made it 7 times slower.
 */
class Spot {
  constructor({ x, y, height, kind }) {
    this.x = x; this.y = y; this.height = height;
    this.color = kind === 'red' ? RED : kind === 'blue' ? BLUE : BLACK;
  }
}
const SPOTS = GOAL_IDS.map((id) => new Spot(GOALS[id]));
// The longest side of the picture that is searched, in pixels. The small one is quick and enough next to a field.
// The large one finds goals that are far away, or on a computer screen.
const SMALL = 640, LARGE = 960;

// Where the phone could be. A pose is [x, y, height, turn, tilt, roll, zoom]: millimeters, radians, and how
// far the lens is from the guess. Tilt and roll are small corrections to the view's `level`.
const X = 0, Y = 1, HEIGHT = 2, TURN = 3, TILT = 4, ROLL = 5, ZOOM = 6;
// Where to look for a phone that hasn't been found yet. heights: mm above the floor. far: mm from the field wall. tilts: degrees down.
// lenses: focal lengths as shares of the picture's longest side. Phones are close to the first list. The second is for
// a match playing on a computer screen, where the camera that filmed it counts too.
const NEAR = { heights: [900, 5000], far: 4500, tilts: [6, 13, 20, 27, 34, 41, 48, 55, 62, 69, 76, 83], lenses: [[0.7, 0.85, 1], [0.4, 0.52, 1.25]] };
// Cameras high in the stands, zoomed in, or hanging above the field. There is more to mix up here, so it's only tried now and then.
const WIDE = { heights: [900, 8000], far: 8500, tilts: NEAR.tilts, lenses: [[], [0.52, 0.7, 0.85, 1, 1.3, 1.65, 2]] };
const OVERHEAD = 2200; // mm. Below this, nobody holds a camera above the field

// What to try while it's lost, one per look: how sharp a picture, how many degrees the phone may lean to the side, and where.
const A_BIT = [-18, -9, 9, 18], A_LOT = [-36, -27, 27, 36];
const TRIES = [[SMALL, [0], NEAR], [LARGE, [0], NEAR], [SMALL, A_BIT, NEAR], [SMALL, [0], NEAR], [LARGE, [0], WIDE], [SMALL, A_LOT, NEAR], [LARGE, A_BIT, NEAR], [LARGE, [0], NEAR]];
// On every fourth look livelook.js turns the picture, in three ways one after the other. Together that covers every way to hold a phone.
const tryNow = (missed) => (missed % 4 === 3 && missed % 36 > 11 ? [SMALL, missed % 36 > 23 ? A_BIT : A_LOT, NEAR] : TRIES[missed % TRIES.length]);

/**
 * One picture, without knowing anything about the ones before it. lens: the focal length in pixels of this image, once it's known.
 * height: about how high the phone was before. Null means lost, and then nothing may be scored from the picture.
 */
export const findField = (image, { lens = null, height = null, size = SMALL } = {}) => find(image, study(image, size), lens, height);

function find(image, picture, lens, height = null, leans = [0], reach = NEAR) {
  const longest = Math.max(picture.width, picture.height), limits = height ? { ...reach, heights: [height - 700, height + 700] } : reach;
  if (lens) return sure(checked(image, search(picture, [lens * picture.scale], leans, limits, 0.04)), 3);
  const [usual, others] = reach.lenses.map((list) => list.map((k) => k * longest));
  return (usual.length ? sure(checked(image, search(picture, usual, leans, limits, 0.12)), 3) : null) ??
    // An unusual lens leaves room for more wrong answers, so then more goals have to be in the picture.
    sure(checked(image, search(picture, others, leans, limits, 0.15)), 5);
}

/** Whether a place that wasn't expected can be believed. Goals that fit very well can do without the tape, because some practice fields have none. */
const sure = (place, goals) => (place && ((place.inView >= goals && place.fits + place.score > 6) || (place.score > 2.4 && place.lead > 1)) ? place : null);

/**
 * The search works with a small picture, where the red and blue parts of a robot can look like a few goals. The full one shows what is right.
 * exact: the camera it gives. fits: how well everything is where it should be. ahead: how much better than from the opposite side of the field.
 */
function checked(image, place) {
  if (!place) return null;
  const { camera, fits, twin } = sharpen(image, place.camera);
  return { ...place, exact: camera, fits, ahead: fits - twin };
}

// home: where the phone was last. lean: how it was held, in degrees. reach: NEAR or WIDE, whichever found it.
export const newTrack = () => ({ last: null, home: null, lens: null, lean: 0, reach: null, missed: 0, doubts: 0 });

/**
 * Follows the phone from picture to picture. Give it the state it returned last time.
 * place is null when it's lost or not sure yet, and then nothing may be scored from that picture.
 */
export function track(state, image) {
  // After a few seconds the person may have walked somewhere else.
  const { missed, home, lens, lean, reach } = state.missed > 15 ? { ...newTrack(), missed: state.missed } : state;
  const [sharpness, tries, where] = tryNow(missed), picture = study(image, state.last?.size ?? sharpness), around = reach ?? where, leans = tries.map((more) => lean + more);
  const lost = { place: null, state: { ...state, home, lens, lean, reach, last: null, doubts: 0, missed: missed + 1 } };
  const found = (place, changes) => ({ place, state: { ...state, last: place, home: place.position, lean: leanOf(place.camera), missed: 0, doubts: 0, ...changes } });

  const next = state.last && checked(image, follow(picture, state.last));
  if (next) {
    // The more goals, the better they show the lens.
    const { state: after } = found(next, { lens: next.matched >= 5 ? lens * 0.9 + next.focal * 0.1 : lens });
    // When the full picture says otherwise, nothing may be read. After a few of those, the phone must be somewhere else.
    if (next.fits > DOUBT && next.ahead > -HALF) return { place: next, state: after };
    return state.doubts > 2 ? lost : { place: null, state: { ...after, doubts: state.doubts + 1 } };
  }

  // Nobody can jump across the field. So look around from about where the phone was, then everywhere.
  const near = home && lens && checked(image, lookAround(picture, home, lens, lean, missed));
  if (near && near.fits > CLOSE && near.ahead > -HALF) return found(near, { lens, reach });
  // Now and then the lens isn't what it seemed to be.
  const place = missed % 3 === 2 ? find(image, picture, null, null, leans, around) : find(image, picture, lens, home?.z, leans, around);
  // One red or blue goal tells the two sides of the field apart. Farther away than the person can have walked, it takes two.
  const jump = place && home && away(place.position, home) > Math.min(2500, 600 + missed * 300);
  return place && place.ahead > (jump ? 3 * HALF : HALF) ? found(place, { lens: place.focal, reach: around }) : lost;
}
// How well a place that follows from the last look has to fit, and one near where the phone was a moment ago.
// Every red or blue goal that is where it should be puts a place ahead of the opposite one by about 1, so HALF is half a goal.
const DOUBT = 1, CLOSE = 3.5, HALF = 0.5;

/** How many degrees the phone leans to the side. */
const leanOf = ({ r1, r2 }) => (Math.atan2(r1.z, -r2.z) * 180) / Math.PI;

const away = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Whether two places put the goals somewhere else in the picture. Standing farther back with a longer lens looks the same. */
function apart(a, b) {
  let seen = 0, moved = 0;
  a.feet.forEach((p, i) => {
    const q = b.feet[i];
    if (!p && !q) return;
    seen += 1;
    if (!p || !q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.04) moved += 1;
  });
  return moved > Math.max(1, seen * 0.34);
}

/** A picture seen through one lens, by a phone held one way. */
const through = (picture, focal, level) => ({ ...picture, focal, level });

// The search

/** Every place that explains two goals at once, then the ones that explain all of them best. */
function search(picture, focals, leans, { heights, tilts, far }, zoom) {
  const guesses = [], room = [1, 1, 0.6, 0.5, 0.1, 0.1, zoom];
  for (const focal of focals) for (const lean of leans) for (const tilt of tilts) {
    const a = (tilt * Math.PI) / 180, b = (lean * Math.PI) / 180, up = [Math.cos(a) * Math.sin(b), -Math.cos(a) * Math.cos(b), -Math.sin(a)];
    const cells = new Map();
    guess(through(picture, focal, levelAxes(up)), heights, far, cells);
    guesses.push(...cells.values());
  }
  const wall = SIZE.rimHalfWidth, snapped = [], tried = new Map();
  for (const { view, pose } of guesses.sort(byScore)) {
    // Many guesses are almost the same place. Two of each are enough.
    const about = [Math.round(pose[X] / 600), Math.round(pose[Y] / 600), Math.round(pose[TURN] / 0.25)].join(), times = tried.get(about) ?? 0;
    if (times === 2) continue;
    if (snapped.length === 260) break;
    tried.set(about, times + 1);
    // Two ways to get closer: straight to the nearest areas, which are the wrong ones when a robot stands there, and for the best ones also in small steps.
    for (const p of [snap(view, pose, room), tried.size < 40 && !times ? climb(view, pose, closeness, [150, 150, 150, 0.04, 0.05, 0.05, 0.04], 4, 25) : null]) {
      if (!p) continue;
      const out = Math.max(Math.abs(p[X]), Math.abs(p[Y]));
      if ((out < wall - 250 && p[HEIGHT] < OVERHEAD) || out > wall + far + 500 || p[HEIGHT] < heights[0] * 0.8 || p[HEIGHT] > heights[1] * 1.15) continue;
      snapped.push(placed(view, p, total(view, p, view.soft)));
    }
  }
  const moves = [60, 60, 60, 0.015, 0.015, 0.015, 0.02];
  // A few tries show which ones are worth more of them.
  const close = distinct(snapped, 14).map(({ view, pose }) => polish(view, pose, moves, 2, 50)).sort(byScore).slice(0, 5);
  return winner(close, moves, 7, 90);
}

/** From one look to the next the phone turns more than it moves. */
function follow(picture, last) {
  const { r1, r2, r3 } = last.camera, level = levelAxes([r1.z, r2.z, r3.z]), { right } = level;
  const turn = Math.atan2(right[0] * r1.y + right[1] * r2.y + right[2] * r3.y, right[0] * r1.x + right[1] * r2.x + right[2] * r3.x);
  const { x, y, z } = last.position, poses = [];
  for (let a = -7; a <= 7; a++) for (let b = -4; b <= 4; b++) for (const roll of [-0.1, 0, 0.1]) poses.push([x, y, z, turn + a * 0.08, b * 0.08, roll, 0]);
  return fromHere(through(picture, last.focal * picture.scale, level), last.position, poses, [0.4, 0.4, 0.15, 0.5, 0.3, 0.15, 0.02], 900);
}

/** Every direction, for a phone that was about here a moment ago. */
function lookAround(picture, position, lens, lean, missed) {
  const poses = [], walked = Math.min(1500, 200 + missed * 150); // mm
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (let turn = 0; turn < 2 * Math.PI; turn += 0.12) for (let tilt = 0.05; tilt < 1.1; tilt += 0.12) for (const roll of [-0.12, 0.05]) {
      poses.push([position.x + dx * walked, position.y + dy * walked, position.z, turn, tilt, roll, 0]);
    }
  }
  const spread = Math.max(0.35, walked / 1000);
  return fromHere(through(picture, lens * picture.scale, levelAxes([Math.sin((lean * Math.PI) / 180), -Math.cos((lean * Math.PI) / 180), 0])), position, poses, [spread, spread, 0.2, 0.3, 0.2, 0.12, 0.03], 500 + walked * 1.5);
}

/** Tries these poses, for a phone that was at this position before. */
function fromHere(view, before, poses, spread, farthest) {
  const starts = poses.map((pose) => ({ pose, score: closeness(view, pose) })).sort(byScore).slice(0, 60);
  const best = distinct(starts.flatMap(({ pose }) => {
    const p = snap(view, pose, spread);
    return p ? [placed(view, p, total(view, p, view.soft))] : [];
  }), 5);
  const found = winner(best, [30, 30, 20, 0.008, 0.008, 0.008, 0.004], 5, 60);
  if (!found || found.matched < 2 || found.matched < 0.6 * found.inView || away(found.position, before) > farthest) return null;
  // The fewer goals there are, the clearer it has to be that no other direction explains the picture as well.
  return found.lead >= (found.matched >= 5 ? 0 : found.matched >= 3 ? 0.4 : 1.2) ? found : null;
}

/** The best few that are really different from each other. */
function distinct(places, most) {
  const best = [];
  for (const one of places.sort(byScore)) {
    if (best.every((other) => apart(other, one))) best.push(one);
    if (best.length === most) break;
  }
  return best;
}

/** Makes each one fit as well as it can. The best then has to beat the best from anywhere else, and `lead` says by how much. */
function winner(places, steps, rounds, tries) {
  const [top, ...others] = places.map(({ view, pose }) => polish(view, pose, steps, rounds, tries)).sort(byScore);
  return top ? finished(top, top.score - (others.find((other) => apart(other, top))?.score ?? 0)) : null;
}

const byScore = (a, b) => b.score - a.score;
const placed = (view, pose, score) => ({ view, pose, score, feet: feet(view, pose) });

function finished({ view, pose, score }, lead) {
  const each = SPOTS.map((spot) => fit(view, pose, rotation(view.level, pose), spot, view.hard)).filter((v) => v !== null);
  const camera = toCamera(view, pose);
  return { camera, position: camera.position, focal: camera.focal, size: Math.max(view.width, view.height), feet: feet(view, pose), score, lead, inView: each.length, matched: each.filter((v) => v > 0.5).length };
}

// Two goals, at least one of them red or blue: [a, b, the way from a to b].
const PAIRS = SPOTS.flatMap((a, i) => SPOTS.flatMap((b, j) => (i === j || a.color === BLACK || (b.color !== BLACK && j < i) ? [] : [{ a, b, gx: b.x - a.x, gy: b.y - a.y }])));

/** Any two goals, seen from above, give one possible place for the phone. */
function guess(view, [lowest, highest], far, cells) {
  const { right, ahead, up } = view.level, inside = SIZE.rimHalfWidth - 200, outside = SIZE.rimHalfWidth + far, overhead = OVERHEAD;
  // Each colored area as a point on the floor, for a phone one unit above it.
  const seen = view.areas.map((list) => list.flatMap(({ x, y }) => {
    const a = (x - view.width / 2) / view.focal, b = (y - view.height / 2) / view.focal, along = (axis) => a * axis[0] + b * axis[1] + axis[2];
    const down = -along(up);
    return down > 0.05 ? [{ x: along(right) / down, y: along(ahead) / down }] : [];
  }));
  for (const { a, b, gx, gy } of PAIRS) {
    // The farther apart they look, the lower the phone.
    const apart = gx * gx + gy * gy, least = Math.max(0.0144, apart / (highest * highest)), most = apart / (lowest * lowest);
    for (const p of seen[a.color]) for (const q of seen[b.color]) {
      const dx = q.x - p.x, dy = q.y - p.y, d = dx * dx + dy * dy;
      if (d < least || d > most) continue;
      const c = (gx * dx + gy * dy) / d, s = (gy * dx - gx * dy) / d, height = Math.sqrt(apart / d);
      const x = a.x - (c * p.x - s * p.y), y = a.y - (s * p.x + c * p.y), out = Math.max(Math.abs(x), Math.abs(y));
      if ((out < inside && height < overhead) || out > outside) continue;
      const pose = [x, y, height, Math.atan2(s, c), 0, 0, 0], score = closeness(view, pose);
      if (score < 0.4) continue;
      // Keep only the best one for each part of the hall and direction.
      const key = ((Math.round(x / 400) + 64) * 128 + Math.round(y / 400) + 64) * 64 + Math.round(pose[TURN] / 0.2) + 32, old = cells.get(key);
      if (!old || old.score < score) cells.set(key, { view, pose, score });
    }
  }
}

/**
 * Moves the phone so that the goals land on the nearest areas of their color, with a few steps of least squares.
 * spread: how far each number of the pose may be from where it starts. The first three are in meters.
 */
function snap(view, from, spread) {
  const size = [1000, 1000, 1000, 1, 1, 1, 1], longest = Math.max(view.width, view.height), noise = 0.012;
  let pose = [...from];
  for (let step = 0; step < 6; step++) {
    const reach = longest * (step < 2 ? 0.09 : step < 4 ? 0.06 : 0.035), here = rotation(view.level, pose);
    const nudged = size.map((s, k) => { const p = [...pose]; p[k] += s * 1e-3; return [p, rotation(view.level, p)]; });
    const m = Array.from({ length: 7 }, () => new Float64Array(8));
    let used = 0;
    for (const spot of SPOTS) {
      const at = foot(view, pose, here, spot);
      if (!at) continue;
      let area = null, near = reach;
      for (const one of view.areas[spot.color]) {
        const d = Math.hypot(one.x - at[0], one.y - at[1]);
        if (d < near) { near = d; area = one; }
      }
      const moves = area && nudged.map(([p, r]) => foot(view, p, r, spot));
      if (!moves || moves.includes(null)) continue;
      used += 1;
      const weight = (spot.color === BLACK ? 0.5 : 1) / (1 + (near / (reach * 0.4)) ** 2), J = moves.map((q) => [(q[0] - at[0]) * 1e3 / view.focal, (q[1] - at[1]) * 1e3 / view.focal]);
      const miss = [(area.x - at[0]) / view.focal, (area.y - at[1]) / view.focal];
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 7; j++) m[i][j] += weight * (J[i][0] * J[j][0] + J[i][1] * J[j][1]);
        m[i][7] += weight * (J[i][0] * miss[0] + J[i][1] * miss[1]);
      }
    }
    if (used < 2) return null;
    for (let k = 0; k < 7; k++) {
      const pull = (noise / spread[k]) ** 2;
      m[k][k] += pull;
      m[k][7] -= (pull * (pose[k] - from[k])) / size[k];
    }
    const move = solve(m);
    if (!move) return null;
    pose = pose.map((v, k) => v + move[k] * size[k]);
    if (!(pose[HEIGHT] > 300) || Math.abs(pose[ZOOM]) > 0.6) return null;
  }
  return pose;
}

/** Small random moves, keeping any that fit the picture better. */
function climb(view, from, fits, steps, rounds, tries) {
  let pose = from, score = fits(view, pose, view.soft);
  for (let round = 0; round < rounds; round++) {
    const center = pose, size = 0.7 ** round;
    for (let i = 0; i < tries; i++) {
      const next = center.map((v, k) => v + view.random() * steps[k] * size), value = fits(view, next, view.soft);
      if (value > score) { pose = next; score = value; }
    }
  }
  return pose;
}
function polish(view, from, steps, rounds, tries) {
  const pose = climb(view, from, total, steps, rounds, tries);
  return placed(view, pose, (total(view, pose, view.soft) + total(view, pose, view.hard)) / 2);
}

// How well a place explains the picture

// Check points on the front of a goal: [across in mm, share of its height]. Its color should be there,
// and shouldn't be at the ones beside it.
const grid = (across, up) => across.flatMap((a) => up.map((h) => [a, h]));
const ON = grid([-50, -25, 0, 25, 50], [0.12, 0.35, 0.6, 0.8]).flat(), BESIDE = grid([-165, -140, 140, 165], [0.12, 0.5]).flat();

function total(view, pose, masks) {
  const turned = rotation(view.level, pose);
  let sum = 0;
  for (const spot of SPOTS) {
    const v = fit(view, pose, turned, spot, masks);
    if (v !== null) sum += Math.min(1, Math.max(-0.2, v)) - 0.38;
  }
  return sum + surroundings(view, pose, turned);
}

// The toggles hang in the middle of each wall and always show some color. Points on each one, and around it: x, y and z, one after the other.
const TOGGLES = QUADRANTS.map((q) => {
  const { x, y } = outward[q], wall = SIZE.toggleOut, point = (along, z) => [x * wall - y * along, y * wall + x * along, z];
  return { on: [-240, -120, 0, 120, 240].flatMap((u) => [...point(u, 312), ...point(u, 344)]), around: [...point(-430, 330), ...point(430, 330), ...point(-150, 460), ...point(150, 460)] };
});
// The floor is gray wherever nothing stands on it.
const FLOOR = [-1600, -1200, -800, -400, 0, 400, 800, 1200, 1600].flatMap((x, _, all) => all.map((y) => [x, y, 0]))
  .filter(([x, y]) => SPOTS.every((spot) => Math.hypot(spot.x - x, spot.y - y) > 170)).flat();
const ROUGH_FLOOR = [-1400, -800, 0, 800, 1400].flatMap((x, _, all) => all.map((y) => [x, y, 0])).flat();
// White tape: from the Midfield's diamond to every corner, and the diamond itself. The points beside it should have none.
const STRIPS = [
  ...[[1, 1, 0], [-1, -1, 0], [1, -1, 24], [-1, 1, 24]].map(([x, y, gap]) => [[330 * x, 330 * y], [1450 * x, 1450 * y], gap]),
  ...[[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => [[600 * x, 0], [0, 600 * y], 0]),
].flatMap(([[x, y], [toX, toY], gap]) => {
  const long = Math.hypot(toX - x, toY - y), a = (toX - x) / long, b = (toY - y) / long, point = (along, across) => [x + a * along - b * across, y + b * along + a * across, 0];
  return Array.from({ length: Math.floor(long / 90) }, (_, i) => { const side = i % 2 ? 1 : -1; return { on: point(i * 90 + 45, side * gap), beside: point(i * 90 + 45, side * 110) }; });
});
const ON_TAPE = STRIPS.flatMap(({ on }) => on), OFF_TAPE = STRIPS.flatMap(({ beside }) => beside);
const some = STRIPS.filter((_, i) => i % 3 === 0), ROUGH_TAPE = some.flatMap(({ on }) => on), ROUGH_REST = some.flatMap(({ on, beside }) => on.map((v, k) => v + 2.6 * (beside[k] - v)));

/** How much of these points has the mask's color. -1 when fewer than `least` of them are in the picture. */
function share({ width, height, focal }, pose, r, points, mask, least) {
  const zoomed = focal * (1 + pose[ZOOM]), middle = width / 2, center = height / 2;
  let sum = 0, n = 0;
  for (let k = 0; k < points.length; k += 3) {
    const x = points[k] - pose[X], y = points[k + 1] - pose[Y], z = points[k + 2] - pose[HEIGHT], depth = r[6] * x + r[7] * y + r[8] * z;
    if (depth < 100) continue;
    const u = Math.floor((zoomed * (r[0] * x + r[1] * y + r[2] * z)) / depth + middle), v = Math.floor((zoomed * (r[3] * x + r[4] * y + r[5] * z)) / depth + center);
    if (u < 0 || v < 0 || u >= width || v >= height) continue;
    sum += mask[v * width + u]; n += 1;
  }
  return n < least ? -1 : sum / n;
}

/** Less certain than the goals, because robots and people hide these too, but it settles things when only a few goals are in the picture. */
function surroundings(view, pose, r) {
  const { hard } = view;
  let sum = 0;
  for (const { on, around } of TOGGLES) {
    const inside = share(view, pose, r, on, hard[ANY], 6);
    if (inside >= 0) sum += 0.7 * (Math.max(-0.2, inside - 0.55 * Math.max(0, share(view, pose, r, around, hard[ANY], 1))) - 0.38);
  }
  // A practice field may have no tape, so finding none counts for nothing.
  const tape = share(view, pose, r, ON_TAPE, hard[TAPE], 16);
  if (tape > 0.1) sum += 2 * Math.max(0, tape - Math.max(0, share(view, pose, r, OFF_TAPE, hard[TAPE], 1)) - 0.1);
  const gray = share(view, pose, r, FLOOR, hard[GRAY], 6);
  return sum + (gray >= 0 ? 2 * (gray - 0.8) : 0);
}

/** 1 when a goal's own color is exactly where it should be. Null when it's outside the picture. */
function fit(view, pose, r, spot, masks) {
  const dx = pose[X] - spot.x, dy = pose[Y] - spot.y, d = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / d, uy = dy / d, mask = masks[spot.color];
  const { width, height } = view, focal = view.focal * (1 + pose[ZOOM]), middle = width / 2, center = height / 2, bx = spot.x + ux * 72 - pose[X], by = spot.y + uy * 72 - pose[Y];
  let inside = 0, beside = 0, n = 0;
  for (let k = 0; k < ON.length + BESIDE.length; k += 2) {
    const own = k < ON.length, list = own ? ON : BESIDE, i = own ? k : k - ON.length, x = bx - uy * list[i], y = by + ux * list[i], z = spot.height * list[i + 1] - pose[HEIGHT];
    const depth = r[6] * x + r[7] * y + r[8] * z, u = Math.floor((focal * (r[0] * x + r[1] * y + r[2] * z)) / depth + middle), v = Math.floor((focal * (r[3] * x + r[4] * y + r[5] * z)) / depth + center);
    const missing = depth < 100 || u < 0 || v < 0 || u >= width || v >= height;
    if (own) { if (missing) return null; inside += mask[v * width + u]; } else if (!missing) { beside += mask[v * width + u]; n += 1; }
  }
  return (inside * 2) / ON.length - (n ? (0.55 * beside) / n : 0);
}

/** A quick first check that forgives being a little off: is there an area of the right color near every goal's foot, gray floor around them, and tape where it belongs? */
function closeness(view, pose) {
  const r = rotation(view.level, pose);
  let sum = 0;
  for (const spot of SPOTS) {
    const at = foot(view, pose, r, spot);
    if (!at || at[0] < 0 || at[1] < 0 || at[0] >= view.width || at[1] >= view.height) continue;
    const { columns, near } = view.nearness[spot.color];
    sum += (near[Math.floor(at[1] / CELL) * columns + Math.floor(at[0] / CELL)] - 0.35) * (spot.color === BLACK ? 0.7 : 1);
  }
  // Most guesses are far off, so only look at the floor for the good ones.
  if (sum < 0.4) return sum;
  const tape = share(view, pose, r, ROUGH_TAPE, view.nearTape, 8);
  return sum + 2 * (share(view, pose, r, ROUGH_FLOOR, view.hard[GRAY], 8) - 0.7) + (tape < 0 ? 0 : 4 * (tape - Math.max(0, share(view, pose, r, ROUGH_REST, view.nearTape, 1))));
}

/** Where the bottom of a goal is in the picture, on the side facing the phone. Null when it's behind the phone. */
function foot(view, pose, r, spot) {
  const dx = pose[X] - spot.x, dy = pose[Y] - spot.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
  const x = spot.x + (72 * dx) / d - pose[X], y = spot.y + (72 * dy) / d - pose[Y], z = -pose[HEIGHT], depth = r[6] * x + r[7] * y + r[8] * z;
  if (depth < 100) return null;
  const focal = view.focal * (1 + pose[ZOOM]);
  return [(focal * (r[0] * x + r[1] * y + r[2] * z)) / depth + view.width / 2, (focal * (r[3] * x + r[4] * y + r[5] * z)) / depth + view.height / 2];
}

/** Every goal's foot, as shares of the picture's longest side, or null for the ones outside the picture. */
function feet(view, pose) {
  const r = rotation(view.level, pose), longest = Math.max(view.width, view.height);
  return SPOTS.map((spot) => {
    const at = foot(view, pose, r, spot);
    return at && at[0] >= 0 && at[1] >= 0 && at[0] < view.width && at[1] < view.height ? [at[0] / longest, at[1] / longest] : null;
  });
}

// Directions

/** right, ahead and up of a phone held level, in the picture's axes (x right, y down, z away from the phone). */
function levelAxes(up) {
  const [x, y, z] = up, m = Math.hypot(x * z, y * z, 1 - z * z), ahead = [(-x * z) / m, (-y * z) / m, (1 - z * z) / m];
  return { right: [ahead[1] * z - ahead[2] * y, ahead[2] * x - ahead[0] * z, ahead[0] * y - ahead[1] * x], ahead, up };
}

/** Field to picture axes, row by row. */
function rotation({ right, ahead, up }, pose) {
  const c = Math.cos(pose[TURN]), s = Math.sin(pose[TURN]), ct = Math.cos(pose[TILT]), st = Math.sin(pose[TILT]), cr = Math.cos(pose[ROLL]), sr = Math.sin(pose[ROLL]);
  // First the turn and the tilt, then the roll.
  const a0 = c, a1 = s, b0 = -s * ct, b1 = c * ct, b2 = -st, c0 = -s * st, c1 = c * st, c2 = ct;
  const p = [cr * a0 - sr * c0, cr * a1 - sr * c1, -sr * c2], q = [b0, b1, b2], u = [sr * a0 + cr * c0, sr * a1 + cr * c1, cr * c2], out = new Array(9);
  for (let row = 0; row < 3; row++) for (let k = 0; k < 3; k++) out[row * 3 + k] = right[row] * p[k] + ahead[row] * q[k] + up[row] * u[k];
  return out;
}

function toCamera(view, pose) {
  const m = rotation(view.level, pose), t = [0, 3, 6].map((r) => -(m[r] * pose[X] + m[r + 1] * pose[Y] + m[r + 2] * pose[HEIGHT]));
  return new FieldCamera(vec(m[0], m[1], m[2]), vec(m[3], m[4], m[5]), vec(m[6], m[7], m[8]), vec(...t),
    (view.focal * (1 + pose[ZOOM])) / view.scale, { x: view.width / view.scale / 2, y: view.height / view.scale / 2 });
}

// Colors

const CELL = 8;        // pixels
const MOST = [14, 14, 26]; // how many areas of each color to consider. Robots and shadows are black too

/** Everything the search needs to know about a picture, worked out once. */
function study(image, size) {
  const small = shrink(image, size), hard = colorMasks(small), goals = [RED, BLUE, BLACK], areas = goals.map((color) => coloredAreas(hard[color], small).slice(0, MOST[color]));
  return { width: small.width, height: small.height, scale: small.width / image.width, hard, soft: goals.map((color) => blur(hard[color], small)), areas, nearness: areas.map((list) => nearnessOf(list, small)), nearTape: spread(hard[TAPE], small), random: dice() };
}

function shrink({ width, height, data }, longest) {
  const size = Math.min(1, longest / Math.max(width, height)), w = Math.round(width * size), h = Math.round(height * size), pixels = new Float32Array(w * h * 3);
  const starts = (to, from) => Int32Array.from({ length: to + 1 }, (_, i) => Math.floor((i * from) / to)), xs = starts(w, width), ys = starts(h, height);
  for (let y = 0, out = 0; y < h; y++) {
    for (let x = 0; x < w; x++, out += 3) {
      let r = 0, g = 0, b = 0;
      for (let v = ys[y]; v < ys[y + 1]; v++) {
        for (let i = (v * width + xs[x]) * 4, end = (v * width + xs[x + 1]) * 4; i < end; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
      }
      const n = (ys[y + 1] - ys[y]) * (xs[x + 1] - xs[x]);
      pixels[out] = r / n; pixels[out + 1] = g / n; pixels[out + 2] = b / n;
    }
  }
  return { width: w, height: h, pixels };
}

/** Red, blue and black areas, judged against the gray floor so the lighting doesn't matter. */
function colorMasks({ width, height, pixels }) {
  const n = width * height, gray = [[], [], []];
  for (let i = Math.floor(n / 4); i < n; i += 5) {
    const r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2], high = Math.max(r, g, b), low = Math.min(r, g, b);
    if (high > 70 && high < 215 && (high - low) / (high + 1) < 0.16) { gray[0].push(r); gray[1].push(g); gray[2].push(b); }
  }
  const floor = gray[0].length > 100 ? gray.map((v) => v.sort((a, b) => a - b)[v.length >> 1]) : [130, 130, 130];
  const masks = [RED, BLUE, BLACK, ANY, GRAY, TAPE].map(() => new Float32Array(n)), light = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = pixels[i * 3] / floor[0], g = pixels[i * 3 + 1] / floor[1], b = pixels[i * 3 + 2] / floor[2], high = Math.max(r, g, b), low = Math.min(r, g, b);
    light[i] = high - low < 0.25 * high ? low : 0;
    if (r > 1.45 * g && r > 1.35 * b && r > 0.55) masks[RED][i] = masks[ANY][i] = 1;
    else if (b > 1.35 * r && b >= 0.95 * g && b > 0.5) masks[BLUE][i] = masks[ANY][i] = 1;
    else if (r > 1.5 * b && g > 1.3 * b && r > 0.7) masks[ANY][i] = 1; // yellow
    else if (high < 0.75 && high - low < 0.22) masks[BLACK][i] = Math.min(1, (0.75 - high) * 5); // bright lights make black a dark gray
    else if (high < 1.35 && low > 0.65 && high - low < 0.2) masks[GRAY][i] = 1;
  }
  // Tape is lighter than what is on both sides of it. Two pixels around it count too, because no place is that exact.
  const sides = [1, width, width + 1, width - 1].map((step) => step * 4);
  for (let i = 5 * width; i < n - 5 * width; i++) {
    if (light[i] > 0.8 && sides.some((step) => light[i] - 0.1 > light[i - step] && light[i] - 0.1 > light[i + step])) for (const near of [0, 1, -1, 2, -2, width, -width, 2 * width, -2 * width]) masks[TAPE][i + near] = 1;
  }
  return masks;
}

/** Averages over five pixels, twice in each direction. */
function blur(mask, { width }) {
  let from = mask;
  for (const step of [1, width, 1, width]) {
    const to = new Float32Array(from.length), edge = 2 * step;
    for (let i = edge; i < from.length - edge; i++) to[i] = (from[i - edge] + from[i - step] + from[i] + from[i + step] + from[i + edge]) / 5;
    from = to;
  }
  return from;
}

/** The bottom middle of each colored area that could be a goal, the likeliest first. */
function coloredAreas(mask, { width, height }) {
  const n = width * height, solid = new Uint8Array(n), found = [], stack = [];
  // Drop specks: keep pixels with most of their neighbors.
  for (let y = 1; y < height - 1; y++) {
    for (let i = y * width + 1, end = i + width - 2; i < end; i++) {
      if (!mask[i]) continue;
      const a = i - width, b = i + width;
      if (mask[a - 1] + mask[a] + mask[a + 1] + mask[i - 1] + mask[i + 1] + mask[b - 1] + mask[b] + mask[b + 1] >= 6) solid[i] = 1;
    }
  }
  for (let start = 0; start < n; start++) {
    if (solid[start] !== 1) continue;
    const area = [];
    let x0 = width, x1 = 0, y0 = height, y1 = 0;
    stack.push(start); solid[start] = 2; // 2: already counted
    while (stack.length) {
      const i = stack.pop(), x = i % width, y = (i - x) / width;
      area.push(i);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const j of [i - 1, i + 1, i - width, i + width]) if (solid[j] === 1) { solid[j] = 2; stack.push(j); }
    }
    const w = x1 - x0 + 3, h = y1 - y0 + 3;
    if (area.length < 15 || w < 5 || w > Math.max(width, height) / 5) continue;
    const low = y1 - Math.max(3, 0.2 * Math.min(h, w * 1.2));
    let sum = 0, count = 0;
    for (const i of area) if (Math.floor(i / width) >= low) { sum += i % width; count += 1; }
    found.push({ x: sum / count, y: y1 + 1, rank: (area.length / (w * h)) * Math.min(w, 60) });
  }
  return found.sort((a, b) => b.rank - a.rank);
}

/** For every small square of the picture, how near the closest of these areas is: 1 is right there, 0 is far away. */
function nearnessOf(areas, { width, height }) {
  const columns = Math.ceil(width / CELL), rows = Math.ceil(height / CELL), near = new Float32Array(columns * rows), reach = Math.max(width, height) * 0.03;
  for (const { x, y } of areas) {
    for (let row = Math.max(0, Math.floor((y - 2 * reach) / CELL)); row <= Math.min(rows - 1, Math.floor((y + 2 * reach) / CELL)); row++) {
      for (let column = Math.max(0, Math.floor((x - 2 * reach) / CELL)); column <= Math.min(columns - 1, Math.floor((x + 2 * reach) / CELL)); column++) {
        const dx = (column + 0.5) * CELL - x, dy = (row + 0.5) * CELL - y, value = Math.exp(-(dx * dx + dy * dy) / (reach * reach));
        near[row * columns + column] = Math.max(near[row * columns + column], value);
      }
    }
  }
  return { columns, near };
}

/** The mask in small squares, each counting for the ones beside it too. For places that aren't exact yet. */
function spread(mask, { width, height }) {
  const columns = Math.ceil(width / CELL), rows = Math.ceil(height / CELL), full = new Float32Array(columns * rows), out = new Float32Array(mask.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (mask[y * width + x]) full[(y >> 3) * columns + (x >> 3)] += 1 / 24;
  const at = (column, row) => (column < 0 || row < 0 || column >= columns || row >= rows ? 0 : Math.min(1, full[row * columns + column]));
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const value = Math.max(at(column, row), 0.7 * Math.max(at(column - 1, row), at(column + 1, row), at(column, row - 1), at(column, row + 1)));
      for (let y = row * CELL; y < Math.min(height, (row + 1) * CELL); y++) out.fill(value, y * width + column * CELL, y * width + Math.min(width, (column + 1) * CELL));
    }
  }
  return out;
}

/** Bell-shaped random numbers that are the same every time, so a picture always gives the same answer. */
function dice(seed = 1) {
  const next = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}
