// Finds the robots, and follows them from one look to the next.
//
// Seen from above, the floor is plain gray, and nothing else on it is as big and as busy as a robot.
import { fromLine, vec } from './camera.js';
import { BLUE, DARK, OUTSIDE, RED, YELLOW } from './colors.js';
import { GOALS, GOAL_IDS } from './field.js';

// The floor as a map of 30 mm cells, first row at the far wall.
const CELL = 30, N = 120, HALF = 1800, HIDDEN = -1;
const cellAt = (x, y) => {
  const i = Math.floor((x + HALF) / CELL), j = Math.floor((HALF - y) / CELL);
  return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
};
const middleOf = (c) => [((c % N) + 0.5) * CELL - HALF, HALF - (Math.floor(c / N) + 0.5) * CELL];

// The white tape is as busy as a robot: [from x, y, to x, y, half its width]
const TAPE = [
  [300, 300, 1500, 1500, 45], [-300, -300, -1500, -1500, 45], [300, -300, 1500, -1500, 75], [-300, 300, -1500, 1500, 75],
  [600, 0, 0, 600, 45], [0, 600, -600, 0, 45], [-600, 0, 0, -600, 45], [0, -600, 600, 0, 45],
];
/** 1 for cells that can never say anything: tape, goals, and the strip along the walls. */
const SKIP = Uint8Array.from({ length: N * N }, (_, c) => {
  const [x, y] = middleOf(c);
  if (Math.max(Math.abs(x), Math.abs(y)) > 1770 || GOAL_IDS.some((id) => Math.hypot(x - GOALS[id].x, y - GOALS[id].y) < 95)) return 1;
  return TAPE.some(([ax, ay, bx, by, wide]) => fromLine(x, y, { x: ax, y: ay }, { x: bx, y: by }) < wide) ? 1 : 0;
});

/** busy: how much is going on in each cell, from 0 for bare floor to 1, or HIDDEN. tint: its color. goals: what was read on them, because the floor behind a stack can't be seen. */
function readFloor(image, camera, reader, goals) {
  const { width: w, height: h, data } = image, eye = camera.position, [gr, gg, gb] = reader.gain.map((g) => g / 3 / reader.floor);
  const busy = new Float32Array(N * N).fill(HIDDEN), tint = new Uint8Array(N * N).fill(OUTSIDE), r = Math.max(1, Math.round(Math.max(w, h) / 640));
  const stacks = GOAL_IDS.map((id) => ({ x: GOALS[id].x - eye.x, y: GOALS[id].y - eye.y, top: GOALS[id].height + 40 + (goals[id]?.halves.length ?? 4) * 70 }));
  for (let c = 0; c < N * N; c++) {
    if (SKIP[c]) continue;
    const [x, y] = middleOf(c), dx = x - eye.x, dy = y - eye.y, away = dx * dx + dy * dy;
    if (behindWall(eye.x, dx, eye.z) || behindWall(eye.y, dy, eye.z)) continue;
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
    tint[c] = reader.tint(at);
  }
  return { busy, tint };
}

/** Whether the wall on the phone's side hides this part of the floor. The walls are about 305 mm high. */
const behindWall = (eye, toward, high) => Math.abs(eye) > 1785 && high * (1 - (Math.abs(eye) - 1785) / Math.abs(toward)) < 315;

// How much each thing about a square of floor speaks for a robot on it: how busy it is, how much of it is colorful, dark and plain, how busy it is
// in front, on the emptier side, on the other side and behind, and how much of it can be seen. Learned from the 135 robots in 43 real match pictures.
const WEIGHTS = [14.1, -1, 4.3, 5, -3.6, -0.9, -0.2, 2.1, 2.3], START = -15;

/** The square of floor around a place, turned toward the phone. sure is above 0 when a robot is more likely than not. Null where too little of it can be seen, and where it's nearly bare. */
function squareAt({ busy, tint }, eye, x, y) {
  const dx = x - eye.x, dy = y - eye.y, away = Math.hypot(dx, dy) || 1, ux = dx / away, uy = dy / away;
  let all = 0, known = 0, color = 0, dark = 0, plain = 0;
  for (let f = -165; f < 180; f += 30) {
    for (let s = -165; s < 180; s += 30) {
      const c = cellAt(x + ux * f - uy * s, y + uy * f + ux * s);
      if (c < 0 || busy[c] === HIDDEN) continue;
      known += 1; all += busy[c];
      if (tint[c] <= YELLOW) color += 1;
      else if (tint[c] === DARK) dark += 1;
      else if (busy[c] < 0.25) plain += 1;
    }
  }
  if (known < 50 || all < known * 0.4) return null;
  const strip = (from, to, left, right) => {
    let sum = 0, cells = 0;
    for (let f = from + 15; f < to; f += 30) {
      for (let s = left + 15; s < right; s += 30) {
        const c = cellAt(x + ux * f - uy * s, y + uy * f + ux * s);
        cells += 1;
        if (c >= 0 && busy[c] !== HIDDEN) sum += busy[c];
      }
    }
    return sum / cells;
  };
  const front = strip(-330, -210, -165, 165), left = strip(-120, 120, -330, -240), right = strip(-120, 120, 240, 330), shadow = Math.min(Math.max((200 * away) / eye.z, 60), 600);
  const found = [all / known, color / known, dark / known, plain / known, front, Math.min(left, right), Math.max(left, right), strip(180, 180 + shadow, -120, 120), known / 144];
  return { sure: found.reduce((sum, v, i) => sum + v * WEIGHTS[i], START), front };
}

/** Whether something this high at place a would cover the floor at place b. */
export function isBehind(eye, a, b, high) {
  const dx = a.x - eye.x, dy = a.y - eye.y, away = Math.hypot(dx, dy) || 1, ahead = ((b.x - a.x) * dx + (b.y - a.y) * dy) / away, aside = ((b.x - a.x) * dy - (b.y - a.y) * dx) / away;
  return ahead > 0 && ahead < 170 + (high * away) / eye.z && Math.abs(aside) < 230;
}

/**
 * Finds the robots in one picture. goals: what the reader found on them.
 * Returns { found, floor, eye }. For each one found, x and y are its middle, sure is how sure it is there, and red says which alliance it is (above 0 red, below 0 blue).
 */
export function findRobots(image, camera, reader, goals) {
  const floor = readFloor(image, camera, reader, goals), eye = camera.position, places = [];
  for (let x = -1620; x <= 1620; x += 60) {
    for (let y = -1620; y <= 1620; y += 60) {
      const square = squareAt(floor, eye, x, y);
      if (square?.sure > 0.5) places.push({ x, y, ...square });
    }
  }
  // What seems to stand right behind a robot is its own top, up to 460 mm high, or higher when no floor can be seen in between.
  const hides = (a, b) => isBehind(eye, a, b, b.front > 0.35 ? 1000 : 460);
  let robots = [];
  for (const place of places.sort((a, b) => b.sure - a.sure)) {
    if (robots.some((r) => Math.hypot(r.x - place.x, r.y - place.y) < 330 || hides(r, place))) continue;
    robots = [...robots.filter((r) => !hides(place, r)), place];
  }
  robots = robots.map((r) => ({ ...settle(floor, eye, r), sure: r.sure }));
  return { found: robots.map((r) => ({ ...r, red: allianceOf(r, robots, image, camera, reader, goals) })), floor, eye };
}

/** The top of a robot covers the floor behind it, so its place comes from its front edge, where the bare floor ends. */
function settle({ busy }, eye, { x, y }) {
  const dx = x - eye.x, dy = y - eye.y, away = Math.hypot(dx, dy) || 1, ux = dx / away, uy = dy / away, line = [];
  for (let f = -390; f <= 240; f += 15) {
    let sum = 0, known = 0;
    for (let s = -90; s <= 90; s += 15) {
      const c = cellAt(x + ux * f - uy * s, y + uy * f + ux * s);
      if (c >= 0 && busy[c] !== HIDDEN) { sum += busy[c]; known += 1; }
    }
    line.push(known > 3 ? sum / known : NaN);
  }
  const edge = line.findIndex((v, i) => v > 0.5 && i + 6 < line.length && !line.slice(i, i + 6).some((next) => next < 0.4));
  const f = edge < 0 ? 0 : edge * 15 - 390 + 280; // measured on the same pictures: robots are up to 460 mm wide, and parts stick out
  return { x: x + ux * f, y: y + uy * f };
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

/** Whether a robot is still where it was: above 0 for yes, below 0 for no, and 0 when the floor there can't be seen. */
function isThere(floor, eye, { x, y }) {
  const sure = [[0, 0], [90, 0], [-90, 0], [0, 90], [0, -90]].reduce((best, [dx, dy]) => Math.max(best, squareAt(floor, eye, x + dx, y + dy)?.sure ?? -Infinity), -Infinity);
  if (sure > -Infinity) return clamp(sure, -4, 4);
  let all = 0, known = 0;
  for (let dx = -165; dx < 180; dx += 30) {
    for (let dy = -165; dy < 180; dy += 30) {
      const c = cellAt(x + dx, y + dy);
      if (c >= 0 && floor.busy[c] !== HIDDEN) { known += 1; all += floor.busy[c]; }
    }
  }
  return known >= 50 && all < known * 0.4 ? -4 : 0;
}

/**
 * Follows the robots from one look to the next. There are never more than four in a match.
 * before: what this gave back for the last look, a list of { x, y, proof, red, looks, still }. proof adds up what speaks for a robot, red what its
 * plates said, looks is how often it was found, and still how many of those it hasn't moved.
 */
export function followRobots(before, { found, floor, eye }) {
  const there = before.map((robot) => isThere(floor, eye, robot)), pairs = [];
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
      x: old.x + (now.x - old.x) / still, y: old.y + (now.y - old.y) / still, proof: Math.min(old.proof + Math.min(now.sure, 4), MOST),
      red: old.red * 0.95 + clamp(now.red, -3, 3), looks: Math.min(old.looks + 1, 20), still,
    });
  }
  // One that wasn't found is still there, unless its place is empty or another robot is on it.
  const doubt = (old, i) => (found.some((now) => apart(old, now) < 330) ? -2 : Math.min(there[i], found.some((now) => isBehind(eye, now, old, 460)) ? -0.3 : 0));
  const all = before.map((old, i) => next.get(i) ?? { ...old, proof: old.proof + doubt(old, i) });
  // What isn't one of them is a new one, unless it's the top of a robot whose base can't be seen right now.
  const isTop = (now) => all.some((robot, i) => i < before.length && isSure(robot) && there[i] >= 0 && isBehind(eye, robot, now, 460));
  const fresh = found.filter((now, j) => !taken.has(j) && !isTop(now)).map(({ x, y, sure, red }) => ({ x, y, proof: Math.min(sure, 4), red: clamp(red, -3, 3), looks: 1, still: 1 }));
  // Two can't be in the same place, so only the better known one stays. With more than four, some have moved while nobody looked, and some are people at the walls.
  const left = [...all, ...fresh].filter((robot) => robot.proof > 0).sort((a, b) => b.proof - a.proof || b.looks - a.looks);
  const real = left.filter((robot, i) => !left.slice(0, i).some((other) => apart(other, robot) < 300)), extra = real.filter(isSure).slice(4);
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

/** Whether part of a robot is in the Midfield, which is enough (SC6). It reaches at least 230 mm from its middle, half the 18 inches it starts with. */
export const inMidfield = ({ x, y }) => Math.abs(x) + Math.abs(y) < 600 || fromLine(Math.abs(x), Math.abs(y), { x: 600, y: 0 }, { x: 0, y: 600 }) < 230;
