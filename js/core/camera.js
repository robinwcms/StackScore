// Where a phone is and what it sees from there. finder.js works out the numbers.
export const vec = (x, y, z) => ({ x, y, z });
export const add = (a, b) => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const times = (a, s) => vec(a.x * s, a.y * s, a.z * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a) => Math.sqrt(dot(a, a));

/** How far a point in the picture is from the line between two others. */
export function fromLine(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.min(Math.max(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0), 1);
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

export class FieldCamera {
  /**
   * r1, r2 and r3 are the rows of the field-to-camera rotation, t moves the field, and focal and center are in pixels.
   * bend is how much the lens curves straight lines: 0 for a phone, below 0 for a wide-angle video camera.
   */
  constructor(r1, r2, r3, t, focal, center, bend = 0) {
    Object.assign(this, { r1, r2, r3, t, focal, center, bend });
  }

  get position() {
    const { r1, r2, r3, t } = this;
    return vec(-(r1.x * t.x + r2.x * t.y + r3.x * t.z), -(r1.y * t.x + r2.y * t.y + r3.y * t.z), -(r1.z * t.x + r2.z * t.y + r3.z * t.z));
  }

  /** The place in the picture, or null for something behind the camera or too far beside it. */
  project(p) {
    const z = dot(this.r3, p) + this.t.z;
    if (!(z > 50)) return null;
    const x = (dot(this.r1, p) + this.t.x) / z, y = (dot(this.r2, p) + this.t.y) / z, out = this.bend * (x * x + y * y);
    if (out < -0.3) return null;
    return { x: this.center.x + this.focal * (1 + out) * x, y: this.center.y + this.focal * (1 + out) * y };
  }

  /** The camera that sees the same from the other side of the field, after half a turn around its middle. */
  across() {
    const [r1, r2, r3] = [this.r1, this.r2, this.r3].map((r) => vec(-r.x, -r.y, r.z));
    return new FieldCamera(r1, r2, r3, this.t, this.focal, this.center, this.bend);
  }

  /** The same camera, moved and turned a little. move: millimeters along x, y and z; turn: radians around the picture's own axes; zoom and bend are added. */
  moved([x, y, z, across, down, ahead, zoom, bend]) {
    const eye = add(this.position, vec(x, y, z)), { r1, r2, r3 } = this;
    const spin = (a, b, angle) => [add(times(a, Math.cos(angle)), times(b, Math.sin(angle))), add(times(b, Math.cos(angle)), times(a, -Math.sin(angle)))];
    let [q2, q3] = spin(r2, r3, across), q1;
    [q3, q1] = spin(q3, r1, down);
    [q1, q2] = spin(q1, q2, ahead);
    return new FieldCamera(q1, q2, q3, vec(-dot(q1, eye), -dot(q2, eye), -dot(q3, eye)), this.focal * (1 + zoom), this.center, this.bend + bend);
  }
}

/** Gaussian elimination. Each row is coefficients followed by the right-hand side. Null when there is no single answer. */
export function solve(m) {
  const n = m.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (!(Math.abs(m[p][c]) > 1e-14)) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}
