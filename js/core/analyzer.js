// Reads a finished field from one photo.
//
// The goals and toggles never move, so nothing has to be "found". The four wall corners give the
// camera position, that gives the exact strip of pixels above each goal, and the strip is then
// matched against stacks that can really be built.
import { add, length, solveCamera, sortCorners, times, vec } from './camera.js';
import { BLUE, ColorReader, DARK, OUTSIDE, RED, YELLOW, colorOf, count, newSlice, pixelIndex, scaled, shareOf } from './colors.js';
import { SLICES, decode } from './decoder.js';
import { GOALS, GOAL_IDS, QUADRANTS, SIZE, outward } from './field.js';

// How much a wide lens can curve the picture, from a little to a lot. See solveCamera().
const LENSES = [-0.04, -0.08, -0.12, -0.16, -0.2, -0.24];
const BLOCKED = 'Something may be blocking this goal';
export const MAYBE_EMPTY = 'An empty goal looks the same from this high up';

/**
 * Reads a photo like analyze(), and also corrects for wide, curved lenses like those of action cameras. They
 * move the goals away from where they are expected, so when three or more goals get a note, it reads the photo
 * again as if it came from each of these lenses and keeps the clearest reading.
 */
export function analyzePhoto(image, corners, focal35 = null, turn = null) {
  let best = analyze(image, corners, focal35, turn);
  if (!best || Object.values(best.goals).filter((goal) => goal.note).length < 3) return best;
  const clearness = ({ goals }) => Object.values(goals).reduce((sum, goal) => sum + goal.confidence / 2 + (goal.note === BLOCKED ? 0 : 1), 0);
  // Most photos come from an ordinary lens, so a curved one has to be clearly better, by as much as one goal going from no idea to sure.
  let most = clearness(best) + 0.5;
  for (const lens of LENSES) {
    const analysis = analyze(image, corners, focal35, turn, lens);
    if (!analysis || clearness(analysis) <= most) continue;
    best = analysis;
    most = clearness(analysis);
  }
  return best;
}

/**
 * image: { width, height, data } like ImageData. corners: four points in pixels, in any order.
 * turn: 0 to 3 quarter turns to force which side is red, or null to work it out from the goals.
 * lens: how much the lens curves the picture, see solveCamera().
 * Returns null when the corners can't belong to a field.
 */
export function analyze(image, corners, focal35 = null, turn = null, lens = 0) {
  const sorted = sortCorners(corners);
  if (sorted.length !== 4) return null;
  let best = null, second = -Infinity;
  for (let t = 0; t < 4; t++) {
    if (turn !== null && turn !== t) continue;
    const camera = solveCamera([0, 1, 2, 3].map((i) => sorted[(i + t) % 4]), image.width, image.height, focal35, lens);
    if (!camera || !(camera.position.z > SIZE.rimHeight + 50)) continue;
    const reader = new ColorReader(image, camera), score = orientationScore(image, camera, reader);
    if (best && score <= best.score) {
      second = Math.max(second, score);
    } else {
      second = Math.max(second, best?.score ?? -Infinity);
      best = { score, camera, reader, turn: t };
    }
  }
  if (!best) return null;
  const { camera, reader } = best;
  const gap = Number.isFinite(second) ? best.score - second : 1;
  return {
    goals: Object.fromEntries(GOAL_IDS.map((id) => [id, readGoal(id, image, camera, reader)])),
    toggles: Object.fromEntries(QUADRANTS.map((q) => [q, readToggle(q, image, camera, reader)])),
    camera,
    // How clearly the red and blue goals showed which way round the field is.
    orientationConfidence: turn !== null ? 1 : Math.min(1, Math.max(0, gap)),
    orientation: best.turn,
    lens,
  };
}

// Which way round

/** Red goals sit on red's side and blue goals on blue's, which settles the rotation. */
function orientationScore(image, camera, reader) {
  let total = 0;
  for (const id of GOAL_IDS) {
    const { kind } = GOALS[id];
    if (kind === 'center') continue;
    const body = bodyTint(id, image, camera, reader);
    if (kind === 'red') total += body.red - body.blue;
    else if (kind === 'blue') total += body.blue - body.red;
    else total += 0.5 * body.dark - 0.5 * (body.red + body.blue);
  }
  return total / 6;
}

function bodyTint(id, image, camera, reader) {
  const column = makeColumn(id, camera, 70), e = newSlice();
  let total = 0;
  for (let z = 15; z <= GOALS[id].height * 0.8; z += 8) {
    for (let u = -40; u <= 40; u += 8) {
      total += 1;
      const at = pixelIndex(image, camera.project(column.point(u, z)));
      if (at < 0) continue;
      e.seen += 1;
      count(reader.tint(at), e);
    }
  }
  return scaled(e, 1 / Math.max(total, 1));
}

// Stacks

/** An upright strip through the middle of a goal, turned to face the camera. */
function makeColumn(id, camera, surface) {
  const p = GOALS[id], eye = camera.position, toCamera = vec(eye.x - p.x, eye.y - p.y, 0);
  const distance = Math.max(length(toCamera), 1), u = times(toCamera, 1 / distance);
  const base = add(vec(p.x, p.y, 0), times(u, surface)), across = vec(-u.y, u.x, 0);
  return {
    tilt: eye.z / distance,   // tangent of the angle the camera looks down at this goal
    point: (along, z) => vec(base.x + across.x * along, base.y + across.y * along, z),
  };
}

/**
 * Finds the goal's own body near where it should be and returns how far off it is, in mm.
 * This soaks up most of the error from imprecise corner taps.
 */
function locate(id, image, camera, reader) {
  const goal = GOALS[id], column = makeColumn(id, camera, 80);
  const cell = 8, side = 30, below = 16, tall = Math.max(Math.trunc((goal.height * 0.6) / cell), 4);
  const columns = side * 2 + 1, rows = below + Math.trunc((goal.height * 0.6) / cell) + 9;
  const wanted = goal.kind === 'red' ? RED : goal.kind === 'blue' ? BLUE : DARK;
  const mask = new Float64Array(rows * columns);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const at = pixelIndex(image, camera.project(column.point((col - side) * cell, (row - below + 0.5) * cell)));
      if (at >= 0 && reader.tint(at) === wanted) mask[row * columns + col] = 1;
    }
  }
  const mean = (u0, u1, z0, z1) => {
    let total = 0, n = 0;
    for (let row = z0 + below; row <= z1 + below; row++) {
      if (row < 0 || row >= rows) continue;
      for (let u = u0; u <= u1; u++) if (Math.abs(u) <= side) { total += mask[row * columns + u + side]; n += 1; }
    }
    return n ? total / n : 0;
  };
  let best = { shift: 0, rise: 0, quality: -1 };
  for (let du = -9; du <= 9; du++) {
    for (let dz = -7; dz <= 7; dz++) {
      const inside = mean(du - 7, du + 7, dz + 1, dz + tall), under = mean(du - 7, du + 7, dz - 5, dz - 1);
      const left = mean(du - 17, du - 12, dz + 1, dz + tall), right = mean(du + 12, du + 17, dz + 1, dz + tall);
      const quality = inside - 0.4 * under - 0.3 * left - 0.3 * right - 0.0012 * (du * du + dz * dz);
      if (quality > best.quality) best = { shift: du * cell, rise: dz * cell, quality };
    }
  }
  return best;
}

const STEEP = Math.tan(Math.PI / 6);  // looking down by more than 30 degrees

function readGoal(id, image, camera, reader) {
  const goal = GOALS[id], column = makeColumn(id, camera, 22), half = SIZE.pinHalfHeight, top = goal.height;
  const anchor = locate(id, image, camera, reader), anchored = anchor.quality > 0.5;

  // Flatten the strip above the goal into a small grid of tints, 5 mm per cell.
  const cell = 5, reach = 46, low = 220, columns = reach * 2 + 1;
  const rows = Math.trunc((low + 110 + half * SLICES) / cell);
  const grid = new Uint8Array(rows * columns).fill(OUTSIDE);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const at = pixelIndex(image, camera.project(column.point((col - reach) * cell, top - low + (row + 0.5) * cell)));
      if (at >= 0) grid[row * columns + col] = reader.tint(at);
    }
  }

  // A red pin in a red goal is one continuous red shape, so color alone can't separate them.
  // Its height can: a pin half makes the shape taller by a known amount.
  const own = goal.kind === 'red' ? RED : goal.kind === 'blue' ? BLUE : null;
  let ownPin = 1;
  if (own !== null) {
    const mid = awayFromZero(anchor.shift / cell) + reach;
    const share = (row, halfWidth) => {
      if (row < 0 || row >= rows) return 0;
      let hits = 0, n = 0;
      for (let col = Math.max(0, mid - halfWidth); col <= Math.min(columns - 1, mid + halfWidth); col++) {
        n += 1;
        if (grid[row * columns + col] === own) hits += 1;
      }
      return hits / n;
    };
    let bottom = null, peak = null;
    for (let row = 0; row < Math.trunc((low - 60) / cell); row++) {
      if (share(row, 8) >= 0.5 && share(row + 1, 8) >= 0.5) { bottom = row; break; }
    }
    for (let row = Math.trunc((low + 115) / cell); row >= 0; row--) {
      if (share(row, 2) >= 0.5 && share(row - 1, 2) >= 0.5) { peak = row; break; }
    }
    if (bottom !== null && peak !== null) {
      const height = (peak - bottom + 1) * cell;
      const bare = goal.height + 120 * column.tilt, withPin = goal.height + half + 64 * column.tilt;
      ownPin = Math.min(Math.max(((height - bare) / Math.max(withPin - bare, 12)) * 2 - 0.5, 0), 1);
    }
  }

  const slices = (shift, rise, lean) => {
    const out = [];
    for (let i = 0; i < SLICES; i++) {
      let e = newSlice(), sides = newSlice(), n = 0, sideCount = 0;
      const start = i * half, to = start + 0.8 * half;
      for (let z = start + 0.2 * half; z <= to + 0.01; z += cell) {
        const row = Math.trunc((z + rise + low) / cell), middle = awayFromZero((shift + lean * z) / cell) + reach;
        if (row >= 0 && row < rows) {
          for (let k = -2; k <= 2; k++) {
            if (middle + k < 0 || middle + k >= columns) continue;
            const tint = grid[row * columns + middle + k];
            if (tint !== OUTSIDE) e.seen += 1;
            count(tint, e);
          }
          for (const k of [-17, -15, -13, 13, 15, 17]) {
            if (middle + k < 0 || middle + k >= columns) continue;
            count(grid[row * columns + middle + k], sides);
            sideCount += 1;
          }
        }
        n += 5;
      }
      e = scaled(e, 1 / Math.max(n, 1)); sides = scaled(sides, 1 / Math.max(sideCount, 1));
      // Pins and cups are narrow. Color that carries on to both sides is something behind.
      e.red *= 1 - 0.8 * Math.max(0, sides.red - 0.25);
      e.blue *= 1 - 0.8 * Math.max(0, sides.blue - 0.25);
      e.yellow *= 1 - 0.8 * Math.max(0, sides.yellow - 0.25);
      e.dark *= 1 - 0.6 * Math.max(0, sides.dark - 0.25);
      out.push(e);
    }
    return out;
  };

  // Stacks lean and corner taps are never perfect, so try small moves and keep the best fit.
  // When the goal's body was found, only small ones.
  const start = anchored ? anchor : { shift: 0, rise: 0 };
  const spread = anchored ? 18 : 60, climb = anchored ? 20 : 32, tries = anchored ? 6 : 10;
  let bestSlices = slices(start.shift, start.rise, 0), best = decode(bestSlices), bestValue = best.gain;
  for (let i = 0; i <= tries; i++) {
    const a = -1 + (2 * i) / tries;
    for (const b of [-1, -0.5, 0, 0.5, 1]) {
      for (const lean of [-0.06, -0.03, 0, 0.03, 0.06]) {
        const s = slices(start.shift + a * spread, start.rise + b * climb, lean), d = decode(s);
        const value = d.gain - (a * a * 0.8 + b * b * 0.6 + Math.abs(lean) * 6);
        if (value > bestValue) { best = d; bestValue = value; bestSlices = s; }
      }
    }
  }
  // A single pin the same color as its goal has to pass the height check above.
  if (own !== null && best.halves.length === 1 && best.halves[0] === goal.kind && ownPin < 0.5) {
    best = { ...best, halves: [], margin: 4 * (0.5 - ownPin) + 0.6 };
  } else if (own !== null && !best.halves.length && ownPin > 0.7) {
    best = { ...best, margin: Math.min(best.margin, 0.6) };
  }

  // Is the goal itself visible, or is a robot in the way?
  const body = bodyTint(id, image, camera, reader);
  const bodySeen = goal.kind === 'red' ? body.red : goal.kind === 'blue' ? body.blue : body.dark;

  const { halves } = best;
  let confidence = 1 - Math.exp(-best.margin / 1.6);
  const used = bestSlices.slice(0, Math.max(halves.length, 1));
  if (halves.length) {
    const fit = halves.map((h, i) => (h === 'hidden' ? 1 - Math.min(1, colorOf(used[i])) : Math.min(1, shareOf(used[i], h) / 0.6)));
    confidence *= 0.4 + (0.6 * fit.reduce((a, b) => a + b, 0)) / fit.length;
  }

  let note = null;
  // A stack that reaches the edge of the photo may go on past it.
  if (Math.min(...used.map((s) => s.seen)) < 0.5 || roomAbove(id, image, camera) < halves.length + 1) {
    note = 'Partly outside the photo'; confidence = Math.min(confidence, 0.2);
  } else if (bodySeen < 0.25) {
    note = BLOCKED; confidence = Math.min(confidence, 0.45);
  } else if (!halves.length && own === null) {
    // Every neutral goal starts with a pin in it, and those can't be removed (SG10).
    note = 'No pins found, but this goal starts with one'; confidence = Math.min(confidence, 0.4);
  } else if (own !== null && halves.length === 1 && halves[0] === goal.kind && column.tilt > STEEP) {
    // From above, the far rim of an empty goal is where the pin would be, and the height check can't tell them apart.
    // Below 0.4, a second photo from above can't confirm it. One from farther away or lower down can.
    note = MAYBE_EMPTY; confidence = Math.min(confidence, 0.35);
  } else if (confidence < 0.66) {
    note = 'Colors were hard to read';
  }

  const shown = Math.max(top + half * (halves.length + 1), 420);
  const crop = bounds([[-150, 0], [150, 0], [-150, shown], [150, shown]].map(([u, z]) => column.point(u, z)), image, camera);
  return { halves, confidence, note, crop };
}

/** How many pin heights of clear picture there are above a goal's rim, or -1 when the goal isn't completely in the picture. */
export function roomAbove(id, { width, height }, camera) {
  const goal = GOALS[id], edge = Math.max(width, height) * 0.01;
  const inside = (z) => {
    const p = camera.project(vec(goal.x, goal.y, z));
    return p !== null && p.x > edge && p.y > edge && p.x < width - edge && p.y < height - edge;
  };
  if (!inside(0) || !inside(goal.height)) return -1;
  let room = 0;
  while (room <= SLICES && inside(goal.height + SIZE.pinHalfHeight * (room + 1))) room += 1;
  return room;
}

// Toggles

function readToggle(quadrant, image, camera, reader) {
  const out = outward[quadrant], along = { x: -out.y, y: out.x }, wall = SIZE.floorHalfWidth + 15;
  const point = (u, z) => vec(out.x * wall + along.x * u, out.y * wall + along.y * u, z);
  const eye = camera.position, fromOutside = eye.x * out.x + eye.y * out.y > wall;
  const steps = 53, sameColor = 0.3, { data } = image;

  // Rows from high to low. The face pointing up is the one that counts, so the first solid stripe
  // of color from the top is the answer.
  const rows = [], ignoredRedOrBlue = [];
  for (let z = 425; z >= 265; z -= 4) {
    const e = newSlice(), sums = [RED, BLUE, YELLOW].map(() => [0, 0, 0, 0]);
    for (let i = 0; i < steps; i++) {
      const u = (i / (steps - 1) - 0.5) * 2 * SIZE.toggleHalfLength * 0.86;
      const at = pixelIndex(image, camera.project(point(u, z)));
      if (at < 0) continue;
      const tint = reader.tint(at);
      e.seen += 1;
      count(tint, e);
      if (tint <= YELLOW) { for (let k = 0; k < 3; k++) sums[tint][k] += data[at + k]; sums[tint][3] += 1; }
    }
    // Color that carries on past an end of the toggle is the gym floor or a person behind it.
    const ends = [-1, 1].map((side) => {
      const found = [];
      for (let u = 385; u <= 475; u += 10) {
        const at = pixelIndex(image, camera.project(point(side * u, z)));
        if (at >= 0) found.push(at);
      }
      return found;
    });
    const carriesOn = (tint) => {
      const [r, g, b, n] = sums[tint];
      return n > 0 && ends.some((end) => end.length > 0 &&
        end.filter((at) => reader.difference(data[at], data[at + 1], data[at + 2], r / n, g / n, b / n) < sameColor).length * 2 > end.length);
    };
    // Rows where red or blue is ignored because it is also behind the toggle are remembered.
    const before = e.red + e.blue;
    if (carriesOn(RED)) e.red = 0;
    if (carriesOn(BLUE)) e.blue = 0;
    ignoredRedOrBlue.push(before - e.red - e.blue > 0.4 * steps);
    if (carriesOn(YELLOW)) e.yellow = 0;
    rows.push(scaled(e, 1 / steps));
  }

  const crop = bounds([[-430, 200], [430, 200], [-430, 460], [430, 460]].map(([u, z]) => point(u, z)), image, camera);
  if (!(Math.max(...rows.map((r) => r.seen)) > 0.4)) return { color: 'yellow', confidence: 0, note: 'Outside the photo', crop: null };

  for (const level of [0.6, 0.4, 0.25]) {
    for (let i = 0; i + 1 < rows.length; i++) {
      for (const color of ['yellow', 'red', 'blue']) {
        if (!(rows[i][color] > level && rows[i + 1][color] > level)) continue;
        let run = i, strength = 0;
        while (run < rows.length && rows[run][color] > level) { strength = Math.max(strength, rows[run][color]); run += 1; }
        let confidence = Math.min(1, strength * (level >= 0.6 ? 1 : 0.6)), note = null;
        if (fromOutside) {
          note = 'Seen from outside the wall';
        } else if (confidence < 0.6) {
          return { color, confidence, note: 'Partly blocked or hard to read', crop };
        } else if (color === 'yellow' && (run - i < 4 || run - i > 18)) {
          // Thinner or thicker than a toggle looks, so it could be something else.
          note = 'Partly blocked or hard to read';
        } else if (color === 'yellow' && ignoredRedOrBlue.slice(Math.max(0, i - 4), i + 1).includes(true)) {
          // The top could be red or blue too, and this the yellow side below it. A red or blue
          // reading is always checked, so only yellow needs the note.
          note = 'The background is a similar color';
        }
        if (note) confidence = Math.min(confidence, 0.5);
        return { color, confidence, note, crop };
      }
    }
  }
  return { color: 'yellow', confidence: 0.1, note: "Couldn't see the toggle", crop };
}

// Helpers

/** Rounds halves away from zero. Math.round sends -2.5 to -2, which would favor one side of a goal. */
const awayFromZero = (v) => Math.sign(v) * Math.round(Math.abs(v));

function bounds(points, image, camera) {
  const p = points.map((q) => camera.project(q));
  if (p.includes(null)) return null;
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
  const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(image.width, Math.max(...xs));
  const y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(image.height, Math.max(...ys));
  return x1 - x0 > 4 && y1 - y0 > 4 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}
