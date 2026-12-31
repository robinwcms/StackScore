// Where a phone is and what it sees from there. finder.js works out the numbers.
export const vec = (x, y, z) => ({ x, y, z });
export const add = (a, b) => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const times = (a, s) => vec(a.x * s, a.y * s, a.z * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a) => Math.sqrt(dot(a, a));

export class FieldCamera {
  /** r1, r2 and r3 are the rows of the field-to-camera rotation, t moves the field, and focal and center are in pixels. */
  constructor(r1, r2, r3, t, focal, center) {
    Object.assign(this, { r1, r2, r3, t, focal, center });
  }

  get position() {
    const { r1, r2, r3, t } = this;
    return vec(-(r1.x * t.x + r2.x * t.y + r3.x * t.z), -(r1.y * t.x + r2.y * t.y + r3.y * t.z), -(r1.z * t.x + r2.z * t.y + r3.z * t.z));
  }

  /** The place in the picture, or null for something behind the camera. */
  project(p) {
    const z = dot(this.r3, p) + this.t.z;
    if (!(z > 50)) return null;
    return {
      x: this.center.x + (this.focal * (dot(this.r1, p) + this.t.x)) / z,
      y: this.center.y + (this.focal * (dot(this.r2, p) + this.t.y)) / z,
    };
  }
}
