// Where the phone was when it took the photo, worked out from the four corners of the field wall.
// Once this is known, every goal and toggle has a known place in the picture.
import { SIZE } from './field.js';

export const vec = (x, y, z) => ({ x, y, z });
export const add = (a, b) => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a, b) => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const times = (a, s) => vec(a.x * s, a.y * s, a.z * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a) => Math.sqrt(dot(a, a));
export const unit = (a) => times(a, 1 / Math.max(length(a), 1e-12));

const W = SIZE.rimHalfWidth, H = SIZE.rimHeight;
export const RIM_CORNERS = [vec(-W, -W, H), vec(W, -W, H), vec(W, W, H), vec(-W, W, H)];

export class FieldCamera {
  /** r1, r2 and r3 are the rows of the world-to-camera rotation. For curve, see straighten(). */
  constructor(r1, r2, r3, t, focal, center, curve = 0) {
    Object.assign(this, { r1, r2, r3, t, focal, center, curve });
  }

  get position() {
    const { r1, r2, r3, t } = this;
    return vec(-(r1.x * t.x + r2.x * t.y + r3.x * t.z), -(r1.y * t.x + r2.y * t.y + r3.y * t.z), -(r1.z * t.x + r2.z * t.y + r3.z * t.z));
  }

  /** The place in the picture, or null for something the camera can't see. */
  project(p) {
    const z = dot(this.r3, p) + this.t.z;
    if (!(z > 50)) return null;
    const x = (this.focal * (dot(this.r1, p) + this.t.x)) / z, y = (this.focal * (dot(this.r2, p) + this.t.y)) / z;
    const bend = this.curve * (x * x + y * y);
    // Past this point the formula folds back into the picture.
    if (1 + 3 * bend <= 0) return null;
    return { x: this.center.x + x * (1 + bend), y: this.center.y + y * (1 + bend) };
  }

  error(corners) {
    let worst = 0;
    for (let i = 0; i < 4; i++) {
      const q = this.project(RIM_CORNERS[i]);
      if (!q) return Infinity;
      worst = Math.max(worst, Math.hypot(q.x - corners[i].x, q.y - corners[i].y));
    }
    return worst;
  }

  moved(d) {
    // d: rotation vector (3), translation (3), log focal
    const w = vec(d[0], d[1], d[2]), angle = length(w);
    const rotate = (v) => {
      if (!(angle > 1e-12)) return v;
      const k = times(w, 1 / angle);
      return add(add(times(v, Math.cos(angle)), times(cross(k, v), Math.sin(angle))), times(k, dot(k, v) * (1 - Math.cos(angle))));
    };
    // Rotate the columns of R, then put them back as rows.
    const { r1, r2, r3, t } = this;
    const a = rotate(vec(r1.x, r2.x, r3.x)), b = rotate(vec(r1.y, r2.y, r3.y)), c = rotate(vec(r1.z, r2.z, r3.z));
    return new FieldCamera(vec(a.x, b.x, c.x), vec(a.y, b.y, c.y), vec(a.z, b.z, c.z),
      vec(t.x + d[3], t.y + d[4], t.z + d[5]), this.focal * Math.exp(d[6]), this.center, this.curve);
  }
}

/** Puts four corner taps, given in any order, into field order (counterclockwise seen from above). */
export function sortCorners(corners) {
  const cx = corners.reduce((s, p) => s + p.x, 0) / corners.length;
  const cy = corners.reduce((s, p) => s + p.y, 0) / corners.length;
  return [...corners].sort((a, b) => Math.atan2(b.y - cy, b.x - cx) - Math.atan2(a.y - cy, a.x - cx));
}

/**
 * Where a corner would be if the lens didn't curve the picture, or null if this lens can't show anything there.
 * A curved lens shows a point that belongs at distance r from the middle at r * (1 + curve * r * r).
 */
function straighten(p, center, curve) {
  const x = p.x - center.x, y = p.y - center.y, shown = Math.sqrt(x * x + y * y);
  let r = shown;
  for (let i = 0; i < 20; i++) {
    const slope = 1 + 3 * curve * r * r;
    if (!(slope > 0.05)) return null;
    r -= (r + curve * r * r * r - shown) / slope;
  }
  const s = shown > 0 ? r / shown : 1;
  return { x: center.x + x * s, y: center.y + y * s };
}

/**
 * marked: the four top corners of the field wall, in image pixels, field order.
 * focal35: the photo's 35 mm equivalent focal length, if the file has it.
 * lens: how much the lens curves the picture. With 0 not at all, and with -0.24 whatever belongs in the corners of the
 * photo shows up 24% closer to the middle.
 */
export function solveCamera(marked, imageWidth, imageHeight, focal35, lens = 0) {
  if (marked.length !== 4) return null;
  const center = { x: imageWidth / 2, y: imageHeight / 2 };
  const diagonal = Math.sqrt(imageWidth * imageWidth + imageHeight * imageHeight), curve = lens / (diagonal / 2) ** 2;
  const corners = lens ? marked.map((p) => straighten(p, center, curve)) : marked;
  if (corners.includes(null)) return null;
  const camera = solveStraight(corners, center, diagonal, focal35);
  if (camera) camera.curve = curve;
  return camera;
}

function solveStraight(corners, center, diagonal, focal35) {
  const h = homography(RIM_CORNERS, corners.map((p) => ({ x: p.x - center.x, y: p.y - center.y })));
  if (!h) return null;
  const estimated = focalFromHomography(h) ?? diagonal * 0.75;
  const clamped = Math.min(Math.max(estimated, diagonal * 0.4), diagonal * 4);
  if (focal35 > 8) {
    const camera = refine(h, (focal35 / 43.267) * diagonal, 0.05, center, corners, diagonal);
    if (camera && camera.error(corners) < diagonal * 0.006) return camera;
    // A cropped photo keeps the original focal length in its metadata. Fall through.
  }
  return refine(h, clamped, 0.6, center, corners, diagonal);
}

function homography(a, b) {
  const m = [];
  for (let i = 0; i < 4; i++) {
    const p = a[i], q = b[i];
    m.push([p.x, p.y, 1, 0, 0, 0, -q.x * p.x, -q.x * p.y, q.x]);
    m.push([0, 0, 0, p.x, p.y, 1, -q.y * p.x, -q.y * p.y, q.y]);
  }
  const s = solveLinear(m);
  return s && [...s, 1];
}

function focalFromHomography(h) {
  // The two in-plane axes must come out perpendicular and the same length.
  const a1 = h[0] * h[1] + h[3] * h[4], b1 = h[6] * h[7];
  const a2 = h[0] * h[0] + h[3] * h[3] - h[1] * h[1] - h[4] * h[4], b2 = h[6] * h[6] - h[7] * h[7];
  const w = -(a1 * b1 + a2 * b2) / (a1 * a1 + a2 * a2);
  return w > 0 && Number.isFinite(w) ? Math.sqrt(1 / w) : null;
}

function pose(h, focal, center) {
  let c1 = vec(h[0] / focal, h[3] / focal, h[6]), c2 = vec(h[1] / focal, h[4] / focal, h[7]), c3 = vec(h[2] / focal, h[5] / focal, h[8]);
  let scale = 2 / (length(c1) + length(c2));
  if (!Number.isFinite(scale)) return null;
  if (c3.z * scale < 0) scale = -scale;
  c1 = times(c1, scale); c2 = times(c2, scale); c3 = times(c3, scale);
  const x = unit(c1), z = unit(cross(x, c2)), y = cross(z, x);
  // Columns to rows. The homography was measured on the rim, so move back to the floor.
  return new FieldCamera(vec(x.x, y.x, z.x), vec(x.y, y.y, z.y), vec(x.z, y.z, z.z), sub(c3, times(z, SIZE.rimHeight)), focal, center);
}

/** Levenberg-Marquardt on the corner positions, with a soft pull toward the starting focal length. */
function refine(h, focal, focalTolerance, center, corners, diagonal) {
  let camera = pose(h, focal, center);
  if (!camera) return null;
  const sigma = diagonal * 0.002;
  const residuals = (c) => {
    const r = [];
    for (let i = 0; i < 4; i++) {
      const s = c.project(RIM_CORNERS[i]);
      if (!s) return null;
      r.push((s.x - corners[i].x) / sigma, (s.y - corners[i].y) / sigma);
    }
    r.push(Math.log(c.focal / focal) / focalTolerance);
    return r;
  };
  const product = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  let current = residuals(camera);
  if (!current) return null;
  let cost = product(current, current), damping = 1e-3;
  const steps = [1e-5, 1e-5, 1e-5, 0.1, 0.1, 0.1, 1e-5];
  for (let round = 0; round < 40; round++) {
    const jacobian = [];
    for (let i = 0; i < 7; i++) {
      const d = [0, 0, 0, 0, 0, 0, 0];
      d[i] = steps[i];
      const r = residuals(camera.moved(d));
      if (!r) return null;
      jacobian.push(r.map((v, k) => (v - current[k]) / steps[i]));
    }
    const m = jacobian.map((row, i) => {
      const out = jacobian.map((other) => product(row, other));
      out[i] *= 1 + damping;
      out.push(-product(row, current));
      return out;
    });
    const d = solveLinear(m);
    if (!d) break;
    const next = camera.moved(d), r = residuals(next);
    if (r) {
      const nextCost = product(r, r);
      if (nextCost < cost) {
        const done = cost - nextCost < 1e-9 * (1 + cost);
        camera = next; current = r; cost = nextCost; damping = Math.max(damping / 5, 1e-9);
        if (done) break;
        continue;
      }
    }
    damping *= 6;
    if (damping > 1e9) break;
  }
  return camera;
}

/** Gaussian elimination with partial pivoting. Each row is coefficients followed by the right-hand side. */
function solveLinear(rows) {
  const m = rows.map((row) => [...row]), n = m.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (!(Math.abs(m[p][c]) > 1e-14)) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}
