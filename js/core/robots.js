// Finds the robots, and follows them from one look to the next.
//
// spots.js says how much a place looks like the middle of a robot. A map of the floor from above says which places can be seen at all. It's bare
// next to a robot and busy where one stands, so it also shows exactly how far a robot is from the edge of the Midfield.
import { fromLine, vec } from './camera.js';
import { BLUE, pixelIndex, RED } from './colors.js';
import { GOALS, GOAL_IDS, outward } from './field.js';
import { Spots } from './spots.js';

// The floor as a map of 30 mm cells, first row at the far wall.
const CELL = 30, N = 120, HALF = 1800, HIDDEN = -1;
const cellAt = (x, y) => {
  const i = Math.floor((x + HALF) / CELL), j = Math.floor((HALF - y) / CELL);
  return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
};
const middleOf = (c) => [((c % N) + 0.5) * CELL - HALF, HALF - (Math.floor(c / N) + 0.5) * CELL];

/** 1 for cells that can never say anything: goals, and the strip along the walls. */
const SKIP = Uint8Array.from({ length: N * N }, (_, c) => {
  const [x, y] = middleOf(c);
  return Math.max(Math.abs(x), Math.abs(y)) > 1770 || GOAL_IDS.some((id) => Math.hypot(x - GOALS[id].x, y - GOALS[id].y) < 95) ? 1 : 0;
});

/**
 * busy: how much is going on in each cell, from 0 for bare floor to 1, or HIDDEN. open: the same, but without looking for people in front of it.
 * goals: what was read on them, because the floor behind a stack can't be seen.
 */
function readFloor(image, camera, reader, goals) {
  const { width: w, height: h, data } = image, eye = camera.position, [gr, gg, gb] = reader.gain.map((g) => g / 3 / reader.floor);
  const busy = new Float32Array(N * N).fill(HIDDEN), r = Math.max(1, Math.round(Math.max(w, h) / 640));
  // A goal outside the picture can hold a stack of any height.
  const stacks = GOAL_IDS.map((id) => ({ x: GOALS[id].x - eye.x, y: GOALS[id].y - eye.y, top: GOALS[id].height + 40 + (goals[id]?.halves.length ?? 14) * 70 }));
  for (let c = 0; c < N * N; c++) {
    if (SKIP[c]) continue;
    const [x, y] = middleOf(c), dx = x - eye.x, dy = y - eye.y, away = dx * dx + dy * dy;
    if (isWalled(eye, dx, dy, 0)) continue;
    if (stacks.some((s) => { const t = (s.x * dx + s.y * dy) / away; return t > 0 && t < 1 && eye.z * (1 - t) < s.top && (s.x * dy - s.y * dx) ** 2 < 85 * 85 * away; })) continue;
    const p = camera.project(vec(x, y, 0));
    if (!p || p.x < r + 1 || p.y < r + 1 || p.x > w - r - 2 || p.y > h - r - 2) continue;
    const at = (Math.floor(p.y) * w + Math.floor(p.x)) * 4, light = data[at] * gr + data[at + 1] * gg + data[at + 2] * gb;
    let low = light, high = light;
    for (let row = -r; row <= r; row++) {
      for (let i = at + (row * w - r) * 4, end = i + r * 8; i <= end; i += 4) {
        const v = data[i] * gr + data[i + 1] * gg + data[i + 2] * gb;
        if (v < low) low = v;
        if (v > high) high = v;
      }
    }
    busy[c] = Math.min(1, Math.max((high - low) / 0.3, (Math.abs(light - 1) - 0.12) / 0.3));
  }
  clearTape(busy, image, camera, reader);
  const open = busy.slice();
  for (const out of Object.values(outward)) hideBehindPeople(busy, image, camera, reader, out);
  return { busy, open };
}

/** Whether the wall on the phone's side hides the place that is dx and dy away and this high, or the toggle on it. */
export const isWalled = (eye, dx, dy, z) => behindWall(eye.x, dx, eye.y, dy, eye.z, z) || behindWall(eye.y, dy, eye.x, dx, eye.z, z);
/** The walls are about 305 mm high, and the toggles 353 mm. */
function behindWall(eye, toward, beside, aside, high, low) {
  const there = (Math.abs(eye) - 1785) / Math.abs(toward); // how far along the line of sight the wall is, from 0 at the phone to 1 at the place
  return there > 0 && high + (low - high) * there < (Math.abs(beside + aside * there) < 350 ? 370 : 315);
}

// The white tape: [from x, y, to x, y, half the space between its two strips]. It's looked for every 6 mm, up to 90 mm beside where it should be.
const TAPE = [
  [300, 300, 1500, 1500, 0], [-300, -300, -1500, -1500, 0], [300, -300, 1500, -1500, 24], [-300, 300, -1500, 1500, 24],
  [600, 0, 0, 600, 0], [0, 600, -600, 0, 0], [-600, 0, 0, -600, 0], [0, -600, 600, 0, 0],
], STEP = 6, REACH = 15;

/** The tape is as busy as a robot. But where it can be seen nothing stands on it, so the floor is bare there. */
function clearTape(busy, image, camera, reader) {
  const { data } = image, [red, green, blue] = reader.gain, bare = [];
  const white = (x, y) => {
    const i = pixelIndex(image, camera.project(vec(x, y, 0)));
    if (i < 0) return NaN;
    const r = data[i] * red, g = data[i + 1] * green, b = data[i + 2] * blue, low = Math.min(r, g, b), high = Math.max(r, g, b);
    return high - low < 0.25 * high ? low / reader.floor : 0.8;
  };
  for (const [ax, ay, bx, by, space] of TAPE) {
    const long = Math.hypot(bx - ax, by - ay), a = (bx - ax) / long, b = (by - ay) / long, two = space / STEP, side = two + 6, wide = REACH + side;
    const at = (along, across) => [ax + a * along - b * across, ay + b * along + a * across];
    // How much whiter each piece of 30 mm is than the floor on both sides of it, for each place it could be at.
    const pieces = Array.from({ length: Math.floor(long / CELL) }, (_, i) => {
      if (!(busy[cellAt(...at((i + 0.5) * CELL, 0))] >= 0)) return null; // it can't be seen
      const line = Array.from({ length: 2 * wide + 1 }, (_, k) => [6, 15, 24].reduce((sum, t) => sum + white(...at(i * CELL + t, (k - wide) * STEP)), 0) / 3);
      return Array.from({ length: 2 * REACH + 1 }, (_, k) => {
        const m = k + side, tape = (line[m - two] + line[m + two]) / 2, floor = Math.max(line[m - side], line[m + side]);
        return tape - (two ? Math.max(line[m], floor) : floor) || 0;
      });
    });
    // All of a line is off by about the same.
    let off = 0, most = 0;
    for (let k = 0; k <= 2 * REACH; k++) {
      const sum = pieces.reduce((all, piece) => all + (piece ? Math.min(Math.max(piece[k], 0), 0.3) : 0), 0);
      if (sum > most) { off = k; most = sum; }
    }
    const seen = pieces.map((piece) => piece !== null && Math.max(...piece.slice(Math.max(off - 2, 0), off + 3)) > 0.12), shift = (off - REACH) * STEP;
    pieces.forEach((_, i) => {
      if (!(seen[i] ? seen[i - 1] || seen[i + 1] : seen[i - 1] && seen[i + 1])) return;
      // The metal of a robot can look like tape, but then it's busy on both sides.
      if ([-1, 1].every((way) => busy[cellAt(...at((i + 0.5) * CELL, shift + way * (space + 60)))] >= 0.5)) return;
      for (let t = 0; t < CELL; t += 10) for (let o = -space - 30; o <= space + 30; o += 10) bare.push(cellAt(...at(i * CELL + t, shift + o)));
    });
  }
  for (const c of bare) if (busy[c] > 0) busy[c] = 0;
}

// People and screens in front of the field

const OUT = 1826, SPOTS = 121; // the outer side of the walls, and how many places along each one are looked at, every 30 mm

/**
 * People and screens between the phone and the field cover the floor too, and look like robots. But they also cover the edge of the wall, and a robot in the field never does.
 * Marks the floor behind them as HIDDEN. out: which way the wall faces.
 */
function hideBehindPeople(busy, image, camera, reader, out) {
  const eye = camera.position, off = eye.x * out.x + eye.y * out.y - OUT, side = eye.y * out.x - eye.x * out.y;
  if (off < 60) return; // the phone isn't on this side
  const place = (u, far, z) => vec(out.x * (OUT - far) - out.y * u, out.y * (OUT - far) + out.x * u, z); // u along the wall, far behind its outer side
  const farOf = (c) => { const [x, y] = middleOf(c); return OUT - x * out.x - y * out.y; };
  // Which place along the wall is right under a cell in the picture.
  const spotOf = (c) => { const [x, y] = middleOf(c); return Math.round((side + ((y * out.x - x * out.y - side) * off) / (off + farOf(c))) / 30) + 60; };
  for (const { from, to } of coveredParts(image, reader, (u, z) => camera.project(place(u, 0, z)))) {
    // Everything above the edge belongs to it, up to the first bare floor.
    const top = new Map(), next = [];
    for (let i = from - 2; i <= to + 2; i++) {
      for (let far = 60, bare = 0; far < 3600 && bare < 2; far += 30) {
        const { x, y } = place(side + (((i - 60) * 30 - side) * (off + far)) / off, far, 0), c = cellAt(x, y);
        if (c < 0 || busy[c] === HIDDEN) continue;
        bare = busy[c] < 0.4 ? bare + 1 : 0;
        if (!bare) top.set(i, far);
      }
    }
    for (let c = 0; c < N * N; c++) {
      if (busy[c] !== HIDDEN && farOf(c) <= (top.get(spotOf(c)) ?? -Infinity) + 15) { busy[c] = HIDDEN; next.push(c); }
    }
    // A screen is wider than its stand.
    const middle = (from + to) / 2, wide = Math.max(10, (to - from) / 2 + 2);
    while (next.length) {
      const c = next.pop();
      for (const d of [-N - 1, -N, -N + 1, -1, 1, N - 1, N, N + 1]) {
        if (busy[c + d] >= 0.5 && Math.abs(spotOf(c + d) - middle) <= wide) { busy[c + d] = HIDDEN; next.push(c + d); }
      }
    }
  }
}

/** The parts of a wall's edge that can't be seen, as { from, to }. Whatever color the edge has, it's the same all along the wall. at: where a place on the wall's outer side is in the picture. */
function coveredParts(image, reader, at) {
  const LOW = 100, ROWS = 37, LINE = ROWS + 1; // looked at every 10 mm, from this high up
  // For each spot, the colors up to each height added up, and how many of them are in the picture. That makes the average of any piece quick.
  const sums = [0, 1, 2, 3].map(() => new Float32Array(SPOTS * LINE)), rgb = [0, 0, 0], seen = [];
  for (let i = 0; i < SPOTS; i++) {
    for (let j = 0; j < ROWS; j++) {
      const s = i * LINE + j, k = pixelIndex(image, at((i - 60) * 30, LOW + j * 10));
      if (k < 0) rgb.fill(0); else reader.color(k, rgb);
      for (let n = 0; n < 3; n++) sums[n][s + 1] = sums[n][s] + rgb[n];
      sums[3][s + 1] = sums[3][s] + (k < 0 ? 0 : 1);
    }
    if (sums[3][i * LINE + ROWS] > 20) seen.push(i);
  }
  if (seen.length < 16) return [];
  const band = (i, z) => { // the average color of 50 mm
    const j = Math.round((z - 20 - LOW) / 10), a = i * LINE + Math.max(j, 0), b = i * LINE + Math.min(j + 5, ROWS), n = sums[3][b] - sums[3][a];
    return n < 3 ? null : [0, 1, 2].map((k) => (sums[k][b] - sums[k][a]) / n);
  };
  const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1], unlike = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // The edge is about 262 mm high, but the phone's place can be a bit off.
  const some = seen.filter((_, k) => k % 3 === 0);
  let edge = null;
  for (let high = 170; high <= 340; high += 10) {
    for (let lean = -80; lean <= 80; lean += 40) {
      const all = some.map((i) => band(i, high + (lean * (i - 60)) / 60)).filter(Boolean);
      if (all.length < some.length * 0.8) continue;
      const color = [0, 1, 2].map((k) => middle(all.map((c) => c[k])));
      if (Math.abs(color[0] + color[1] + color[2] - 3) < 0.6 && Math.max(...color) - Math.min(...color) < 0.15) continue; // that's the floor
      const far = all.map((c) => unlike(c, color)), same = far.filter((d) => d < 0.25).length / all.length, value = same - middle(far) * 0.5 - (Math.abs(lean) + Math.abs(high - 262)) * 0.0003;
      if (!edge || value > edge.value) edge = { high, lean, color, same, value };
    }
  }
  if (!edge || edge.same < 0.4) return [];
  const parts = [];
  for (const i of seen) {
    // The toggle sits on top of the wall, and its two holders reach over the edge. Close to the corners, match loaders do.
    const u = Math.abs(i - 60) * 30, colorful = (c) => Math.max(...c) - Math.min(...c) > Math.max(0.3 * Math.max(...c), 0.2), fixed = (c) => (u < 400 || u > 1400) && colorful(c);
    if (u > 290 && u < 400) continue;
    const near = [0, -40, 40].map((up) => band(i, edge.high + (edge.lean * (i - 60)) / 60 + up)).filter(Boolean);
    if (!near.length || !near.every((c) => unlike(c, edge.color) > 0.4 && !fixed(c))) continue;
    const last = parts[parts.length - 1];
    if (last && i - last.to <= 3) last.to = i; else parts.push({ from: i, to: i });
  }
  return parts.filter(({ from, to }) => to > from || Math.abs(from - 60) < 10); // a single spot is only something in the middle, where screens stand
}

/**
 * How much a place looks like the middle of a robot: { sure, x, y, hidden }. sure is above 0 when that's more likely than not, x and y are where the middle
 * seems to be, and hidden is how much of the floor there is behind people. Null where too little can be seen.
 */
function robotAt({ busy, open }, spots, x, y) {
  const dx = x - spots.eye.x, dy = y - spots.eye.y, away = Math.hypot(dx, dy) || 1, ux = dx / away, uy = dy / away;
  let all = 0, known = 0, hidden = 0;
  for (let f = -165; f < 180; f += 30) {
    for (let s = -165; s < 180; s += 30) {
      const c = cellAt(x + ux * f - uy * s, y + uy * f + ux * s);
      if (c < 0 || open[c] === HIDDEN) continue;
      known += 1; all += open[c];
      if (busy[c] === HIDDEN) hidden += 1;
    }
  }
  if (known < 20) return null;
  hidden /= known;
  if (all < known / 2) return { sure: -9, x, y, hidden }; // mostly bare floor
  const said = spots.judge(x, y, [known / 144, all / known, hidden]);
  if (!said) return null;
  const [sure, right, behind] = said;
  return { sure, x: x + right * uy + behind * ux, y: y + behind * uy - right * ux, hidden };
}

/** Whether something this high at place a would cover the floor at place b. */
export function isBehind(eye, a, b, high) {
  const dx = a.x - eye.x, dy = a.y - eye.y, away = Math.hypot(dx, dy) || 1, ahead = ((b.x - a.x) * dx + (b.y - a.y) * dy) / away, aside = ((b.x - a.x) * dy - (b.y - a.y) * dx) / away;
  return ahead > 0 && ahead < 170 + (high * away) / eye.z && Math.abs(aside) < 230;
}

// Places 200 mm apart are looked at, and the middle of a robot is never farther out than 1660 mm. BESIDE: where to look again, next to a place.
const GRID = 200, FAR = 1660, BESIDE = [[60, 0], [-60, 0], [0, 60], [0, -60]];
// How far it is from middle to middle when two robots touch.
const TOUCHING = 410;

/**
 * Finds the robots in one picture. goals: what the reader found on them.
 * Returns { found, eye, at }. For each one found, x and y are its middle, gap is how far it is from the Midfield (below 0 when part of it is inside),
 * sure is how sure it is there, and red says which alliance it is (above 0 red, below 0 blue). at looks at any other place in the same picture, see robotAt().
 */
export function findRobots(image, camera, reader, goals) {
  const floor = readFloor(image, camera, reader, goals), eye = camera.position, spots = new Spots(image, camera, reader), at = (x, y) => robotAt(floor, spots, x, y), places = [], robots = [];
  // The best of a place and others near where it points to.
  const better = (place, around) => around.reduce((best, [dx, dy]) => {
    const other = at(clamp(place.x + dx, -FAR, FAR), clamp(place.y + dy, -FAR, FAR));
    return other?.sure > best.sure ? { ...other, from: place.from } : best;
  }, place);
  for (let x = -1600; x <= 1600; x += GRID) {
    for (let y = -1600; y <= 1600; y += GRID) {
      const place = at(x, y);
      // It points to where the middle of the robot is, and from there it can be seen better.
      if (place?.sure > -3) places.push(better({ ...place, from: { x, y } }, [[0, 0]]));
    }
  }
  // Whether it's none of the robots found so far. Of two that touch, each can point a bit to the other one. Then it counts how far apart the places themselves are.
  const isOther = (place) => robots.every((robot) => apart(robot, place) >= 330 || (apart(robot, place) >= 250 && apart(robot, place.from) >= 330));
  for (let place of places.sort((a, b) => b.sure - a.sure)) {
    for (let i = 0; i < 2 && place.sure > -1.5 && isOther(place); i++) {
      const next = better(place, BESIDE);
      if (next === place) break;
      place = next;
    }
    if (place.sure > 0 && isOther(place)) robots.push(...(asPair(place, robots, at, eye, floor) ?? [place]));
  }
  moveApart(robots);
  return { found: robots.map((robot) => ({ ...robot, gap: gapAt(floor, eye, robot), red: allianceOf(robot, robots, image, camera, reader, goals) })), eye, at };
}

/**
 * Two robots that touch can look like a single one between them. Then it looks like a robot to the left and to the right of that place as well, and the floor
 * is covered as far as two robots reach. Returns those two, or null. Only for left and right, because a tall robot always covers the floor behind it.
 */
function asPair(place, robots, at, eye, floor) {
  const dx = place.x - eye.x, dy = place.y - eye.y, away = Math.hypot(dx, dy) || 1, sides = [1, -1].map((side) => [(side * dy) / away, (-side * dx) / away]);
  const pair = sides.map(([ux, uy]) => at(place.x + (ux * TOUCHING) / 2, place.y + (uy * TOUCHING) / 2)), [a, b] = pair;
  const wide = sides.every(([ux, uy]) => isCovered(floor, place, ux, uy)), least = wide ? -1 : 0;
  if (!(a?.sure > least && b?.sure > least) || a.sure + b.sure + (wide ? 2 : 0) <= place.sure || apart(a, b) < 200) return null;
  moveApart(pair);
  return pair.some((one) => robots.some((robot) => apart(robot, one) < 300)) ? null : pair;
}

/** Whether something covers the floor from 215 to 395 mm away from a place. ux and uy: one mm in that direction. */
function isCovered({ open }, { x, y }, ux, uy) {
  let all = 0, known = 0;
  for (let far = 230; far < 395; far += 30) {
    for (let s = -135; s <= 135; s += 30) {
      const c = cellAt(x + ux * far - uy * s, y + uy * far + ux * s);
      if (c >= 0 && open[c] !== HIDDEN) { known += 1; all += open[c]; }
    }
  }
  return known >= 30 && all > 0.6 * known;
}

/** Robots can't stand in each other, so those that are too close are moved apart. */
function moveApart(robots) {
  robots.forEach((a, i) => robots.slice(i + 1).forEach((b) => {
    const more = Math.max(TOUCHING / apart(a, b) - 1, 0) / 2, mx = (a.x - b.x) * more, my = (a.y - b.y) * more;
    a.x += mx; a.y += my; b.x -= mx; b.y -= my;
  }));
}

// A robot from above, a square of 400 mm. For each way it can be turned: places all over it, and places 60 mm beside it, both as [along the line of sight, across it].
const HALF_ROBOT = 200, TURNS = [0, 15, 30, 45, 60, 75].map((degrees) => {
  const c = Math.cos((degrees * Math.PI) / 180), s = Math.sin((degrees * Math.PI) / 180), turned = ([p, q]) => [p * c - q * s, p * s + q * c], steps = Array.from({ length: 10 }, (_, i) => i * 40 - 180);
  const inside = steps.flatMap((p) => steps.map((q) => turned([p, q])));
  // Its top covers the floor behind it, so only what's in front of it and to its sides can say something.
  const beside = steps.flatMap((p) => [[p, -260], [p, 260], [-260, p], [260, p]].map(turned)).filter(([f, l]) => !inside.some(([a, b]) => a <= f && Math.abs(b - l) < 40));
  return { c, s, inside, beside };
});

/** How far a robot is from the Midfield, below 0 when part of it is inside. Close to its middle, a square of its size is busy inside and has bare floor beside it. */
function gapAt({ busy }, eye, { x, y }) {
  const dx = x - eye.x, dy = y - eye.y, away = Math.hypot(dx, dy) || 1, ux = dx / away, uy = dy / away;
  const add = (px, py, places) => {
    let sum = 0;
    for (const [f, l] of places) {
      const c = cellAt(px + ux * f - uy * l, py + uy * f + ux * l);
      if (c >= 0 && busy[c] !== HIDDEN) sum += busy[c] - 0.5;
    }
    return sum;
  };
  let best = { value: -Infinity };
  const look = (f, l, turn) => {
    const px = x + ux * f - uy * l, py = y + uy * f + ux * l, { inside, beside } = TURNS[turn], value = add(px, py, inside) - 1.5 * add(px, py, beside);
    if (value > best.value) best = { value, f, l, turn, x: px, y: py };
  };
  for (let turn = 0; turn < 6; turn++) for (let f = -60; f <= 60; f += 60) for (let l = -60; l <= 60; l += 60) look(f, l, turn);
  const { f, l, turn } = best;
  for (const other of [turn, (turn + 1) % 6, (turn + 5) % 6]) for (const a of [-30, 0, 30]) for (const b of [-30, 0, 30]) look(f + a, l + b, other);
  const { c, s } = TURNS[best.turn], cos = ux * c - uy * s, sin = uy * c + ux * s;
  let gap = Infinity;
  for (let p = -HALF_ROBOT; p <= HALF_ROBOT; p += 25) for (let q = -HALF_ROBOT; q <= HALF_ROBOT; q += 25) gap = Math.min(gap, fromMidfield(best.x + p * cos - q * sin, best.y + p * sin + q * cos));
  return gap;
}

// Red or blue

const SPAN = 46, WIDE = 9, TALL = 5; // steps of 10 mm: how much of the picture is searched, and a bit less than a license plate

/**
 * Every robot has license plates in its alliance's color. Its other parts can have any color, so only a solid patch of about a plate's size counts.
 * Above 0 for red, below 0 for blue.
 */
function allianceOf({ x, y }, robots, image, camera, reader, goals) {
  const eye = camera.position, dx = x - eye.x, dy = y - eye.y, away = Math.hypot(dx, dy) || 1;
  const middle = camera.project(vec(x, y, 190)), beside = camera.project(vec(x - (dy * 100) / away, y + (dx * 100) / away, 190));
  if (!middle || !beside) return 0;
  // a and b: one step to the right in the picture. One step down is -b and a.
  const a = (beside.x - middle.x) / 10, b = (beside.y - middle.y) / 10, step = Math.hypot(a, b), { width, height, data } = image, [gr, gg, gb] = reader.gain.map((g) => g / reader.floor);
  // A plate belongs to the robot whose middle is closest to it, and stacks have the same colors as plates.
  const others = robots.flatMap((r) => { const p = r.x === x && r.y === y ? null : camera.project(vec(r.x, r.y, 190)); return p ? [p] : []; });
  const stacks = GOAL_IDS.flatMap((id) => {
    const g = GOALS[id], low = camera.project(vec(g.x, g.y, 0)), high = camera.project(vec(g.x, g.y, g.height + (goals[id]?.halves.length ?? 4) * 75 + 60));
    return low && high ? [{ low, high, wide: 7.5 * step * (away / Math.max(Math.hypot(g.x - eye.x, g.y - eye.y), 1)) }] : [];
  });
  const mine = (px, py) => others.every((o) => Math.hypot(px - o.x, py - o.y) > Math.hypot(px - middle.x, py - middle.y)) && !stacks.some(({ low, high, wide }) => fromLine(px, py, low, high) < wide);
  // How many cells above and to the left are red or blue. That makes the sum over any rectangle quick.
  const line = SPAN + 1, red = new Uint16Array(line * line), blue = new Uint16Array(line * line);
  for (let row = 0; row < SPAN; row++) {
    for (let col = 0, r = 0, l = 0; col < SPAN; col++) {
      const px = middle.x + a * (col - SPAN / 2) - b * (row - SPAN / 2), py = middle.y + b * (col - SPAN / 2) + a * (row - SPAN / 2), i = (row + 1) * line + col + 1;
      if (px >= 0 && py >= 0 && px < width && py < height) {
        const at = (Math.floor(py) * width + Math.floor(px)) * 4, color = plateColor(data[at] * gr, data[at + 1] * gg, data[at + 2] * gb);
        if (color !== null && mine(px, py)) { if (color === RED) r += 1; else l += 1; }
      }
      red[i] = red[i - line] + r; blue[i] = blue[i - line] + l;
    }
  }
  const solid = (sums) => {
    let most = 0;
    for (let row = TALL; row <= SPAN; row++) {
      for (let col = WIDE; col <= SPAN; col++) {
        const i = row * line + col, above = i - TALL * line;
        most = Math.max(most, sums[i] - sums[i - WIDE] - sums[above] + sums[above - WIDE]);
      }
    }
    return Math.sqrt(most / (WIDE * TALL));
  };
  return 2.6 * solid(red) - 5.4 * solid(blue) + 1.3; // learned from the same pictures
}

/** RED, BLUE or null. Paler than what the reader takes for a pin, because plates have white letters. */
function plateColor(r, g, b) {
  const high = Math.max(r, g, b), chroma = high - Math.min(r, g, b);
  if (chroma < 0.2 || chroma < 0.32 * high) return null;
  if (high === r) return chroma > 0.28 && chroma > 0.38 * high && Math.abs(g - b) < 0.4 * chroma ? RED : null;
  return high === b && r <= g + 0.17 * chroma && g - r < 0.87 * chroma ? BLUE : null;
}

// From one look to the next

/** A robot is believed in once this much speaks for it, over at least three looks. */
const SURE = 7, MOST = 14;
export const isSure = (robot) => robot.looks >= 3 && robot.proof >= SURE;

const clamp = (v, low, high) => Math.min(Math.max(v, low), high);
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** What looks like a robot in a corner is often a person or a screen behind it. From 0 to 8, more the closer it is to one. */
const inCorner = ({ x, y }) => clamp((Math.min(Math.abs(x), Math.abs(y)) - 1400) / 10, 0, 8);

/** Whether a robot is still where it was: above 0 for yes, below 0 for no, and 0 when the floor there can't be seen. */
function isThere(at, { x, y }) {
  const here = at(x, y);
  if (!here) return 0;
  const again = here.sure > -3 ? at(here.x, here.y) : null, sure = Math.max(here.sure, again?.sure ?? -Infinity);
  return here.hidden > 0.5 ? Math.max(Math.min(sure, 4), 0) : clamp(sure, -4, 4);
}

/**
 * Follows the robots from one look to the next. There are never more than four in a match.
 * before: what this gave back for the last look, a list of { x, y, gap, proof, red, looks, still }. proof adds up what speaks for a robot, red what its
 * plates said, looks is how often it was found, and still how many of those it hasn't moved.
 */
export function followRobots(before, { found, eye, at }) {
  const there = before.map((robot) => isThere(at, robot)), pairs = [];
  before.forEach((old, i) => found.forEach((now, j) => {
    // It has only moved if its old place is empty now, can't be seen, or is covered by its own top. For one that stood still, a faint sign somewhere else isn't enough.
    const far = apart(old, now), parked = old.still >= 4, unseen = isBehind(eye, now, old, 460) || (there[i] === 0 && !isBehind(eye, old, now, 1000));
    const moved = far < 700 && (parked ? there[i] <= -1 || (unseen && now.sure >= 3) : there[i] < 0 || unseen);
    // Two robots side by side are told apart by their plates.
    if (far < 250 || moved) pairs.push({ i, j, far, cost: far + clamp(-3 * old.red * clamp(now.red, -3, 3), 0, 250) });
  }));
  const next = new Map(), taken = new Set();
  for (const { i, j, far } of pairs.sort((a, b) => a.cost - b.cost)) {
    if (next.has(i) || taken.has(j)) continue;
    taken.add(j);
    const old = before[i], now = found[j], still = far < 250 ? Math.min(old.still + 1, 12) : 1; // standing still, its place gets better with every look
    next.set(i, {
      x: old.x + (now.x - old.x) / still, y: old.y + (now.y - old.y) / still, gap: gapOf(old) + (gapOf(now) - gapOf(old)) / still, proof: Math.min(old.proof + Math.min(now.sure, 4), MOST),
      red: old.red * 0.95 + clamp(now.red, -3, 3), looks: Math.min(old.looks + 1, 20), still,
    });
  }
  // One that wasn't found is still there, unless its place is empty or another robot is on it.
  const doubt = (old, i) => (found.some((now) => apart(old, now) < 330) ? -2 : Math.min(there[i], found.some((now) => isBehind(eye, now, old, 460)) ? -0.3 : 0));
  const all = before.map((old, i) => next.get(i) ?? { ...old, proof: old.proof + doubt(old, i) });
  // What isn't one of them is a new one, unless it's the top of a robot whose base can't be seen right now.
  const isTop = (now) => all.some((robot, i) => i < before.length && isSure(robot) && there[i] >= 0 && isBehind(eye, robot, now, 460));
  const fresh = found.filter((now, j) => !taken.has(j) && !isTop(now)).map((r) => ({ x: r.x, y: r.y, gap: gapOf(r), proof: Math.min(r.sure, 4), red: clamp(r.red, -3, 3), looks: 1, still: 1 }));
  // Two can't be in the same place, so only the better known one stays. With more than four, some have moved while nobody looked, and some are people at the walls.
  const left = [...all, ...fresh].filter((robot) => robot.proof > 0).sort((a, b) => b.proof - a.proof || b.looks - a.looks);
  const real = left.filter((robot, i) => !left.slice(0, i).some((other) => apart(other, robot) < 300)), extra = real.filter(isSure).sort((a, b) => b.proof - inCorner(b) - a.proof + inCorner(a)).slice(4);
  return real.filter((robot) => !extra.includes(robot));
}

/**
 * Which alliance each robot belongs to: 'red', 'blue', or null when that isn't clear.
 * Each alliance has at most two, so with three or four robots their plates are compared with each other.
 */
export function alliancesOf(robots) {
  const order = robots.map((_, i) => i).sort((a, b) => robots[b].red - robots[a].red), sides = robots.map(() => null), splits = [];
  for (let reds = Math.max(0, order.length - 2); reds <= Math.min(2, order.length); reds++) {
    splits.push({ reds, fit: order.reduce((sum, i, k) => sum + (k < reds ? robots[i].red : -robots[i].red), 0) });
  }
  const [{ reds, fit }, second] = splits.sort((a, b) => b.fit - a.fit), last = order[reds - 1], first = order[reds];
  order.forEach((i, k) => { sides[i] = k < reds ? 'red' : 'blue'; });
  // The last red one and the first blue one could be the other way around.
  if (last !== undefined && first !== undefined && robots[last].red - robots[first].red < 2) sides[last] = sides[first] = null;
  if (second && fit - second.fit < 2) sides[order.reduce((a, b) => (Math.abs(robots[b].red) < Math.abs(robots[a].red) ? b : a))] = null;
  return sides;
}

/** How far a place is from the edge of the Midfield, in mm. Below 0 inside. */
const fromMidfield = (x, y) => (Math.abs(x) + Math.abs(y) - 600) / Math.SQRT2;
/** Matches saved by an older version only have the middle of a robot. It reaches at least 230 mm, half the 18 inches it starts with. */
const gapOf = ({ x, y, gap }) => gap ?? fromMidfield(x, y) - 230;

/** Whether part of a robot is in the Midfield, which is enough (SC6). */
export const inMidfield = (robot) => gapOf(robot) < 0;
