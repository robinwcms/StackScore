// Sorts pixels into the game's colors after correcting for the gym's lighting.
import { vec } from './camera.js';

export const RED = 0, BLUE = 1, YELLOW = 2;
export const TINT = { red: RED, blue: BLUE, yellow: YELLOW };
export const DARK = 3;     // opaque cup, black goal
export const PALE = 4;     // floor, wall, empty clear cup
export const OUTSIDE = 5;  // not in the picture

/** An image is { width, height, data }, with four bytes for each pixel, like ImageData. */
export function pixelIndex(image, p) {
  if (!p || !(p.x >= 0 && p.y >= 0 && p.x < image.width && p.y < image.height)) return -1;
  return (Math.floor(p.y) * image.width + Math.floor(p.x)) * 4;
}

export class ColorReader {
  /** The foam tiles are neutral gray, so whatever tint they have in the photo is the lighting. */
  constructor(image, camera) {
    this.data = image.data;
    this.gain = [1, 1, 1];
    this.floor = 130;   // brightness of the gray floor tiles, 0 to 255
    const channels = [[], [], []];
    for (let i = 0; i < 48; i++) {
      for (let j = 0; j < 48; j++) {
        const at = pixelIndex(image, camera.project(vec((i / 47 - 0.5) * 3300, (j / 47 - 0.5) * 3300, 0)));
        if (at >= 0) for (let k = 0; k < 3; k++) channels[k].push(image.data[at + k]);
      }
    }
    if (channels[0].length <= 200) return;
    const middle = channels.map((c) => c.sort((a, b) => a - b)[Math.floor(c.length / 2)]);
    const mean = (middle[0] + middle[1] + middle[2]) / 3;
    this.gain = middle.map((v) => Math.min(Math.max(mean / Math.max(v, 1), 0.6), 1.7));
    this.floor = Math.min(Math.max(mean, 25), 235);
  }

  /** How different two colors look, from 0 for the same to about 1 for a red pin and a gray tile. */
  difference(r1, g1, b1, r2, g2, b2) {
    const r = (r1 - r2) * this.gain[0], g = (g1 - g2) * this.gain[1], b = (b1 - b2) * this.gain[2];
    return Math.sqrt(r * r + g * g + b * b) / this.floor;
  }

  /** The color itself, corrected for the lighting: 1 is as bright as the floor. */
  color(at, to) { for (let k = 0; k < 3; k++) to[k] = (this.data[at + k] * this.gain[k]) / this.floor; }

  tint(at) {
    if (at < 0) return OUTSIDE;
    const r = Math.min(this.data[at] * this.gain[0], 255);
    const g = Math.min(this.data[at + 1] * this.gain[1], 255);
    const b = Math.min(this.data[at + 2] * this.gain[2], 255);
    const hi = Math.max(r, g, b), chroma = hi - Math.min(r, g, b);
    if (hi > 0 && chroma / hi > 0.3 && chroma > Math.max(16, this.floor * 0.17)) {
      let hue = hi === r ? (60 * (g - b)) / chroma : hi === g ? (60 * (b - r)) / chroma + 120 : (60 * (r - g)) / chroma + 240;
      if (hue < 0) hue += 360;
      if (hue < 24 || hue > 328) return RED;
      if (hue >= 32 && hue < 78) return YELLOW;
      if (hue > 178 && hue < 255) return BLUE;
    }
    return hi < this.floor * 0.78 ? DARK : PALE;
  }
}

// What the pixels say about one slice: how much of it is each color, and how much is in the picture.
export const newSlice = () => ({ red: 0, blue: 0, yellow: 0, dark: 0, seen: 0 });
export function count(tint, slice) {
  if (tint === RED) slice.red += 1;
  else if (tint === BLUE) slice.blue += 1;
  else if (tint === YELLOW) slice.yellow += 1;
  else if (tint === DARK) slice.dark += 1;
}
export const scaled = (e, s) => ({ red: e.red * s, blue: e.blue * s, yellow: e.yellow * s, dark: e.dark * s, seen: e.seen * s });
export const colorOf = (e) => e.red + e.blue + e.yellow;
export const shareOf = (e, half) => (half === 'hidden' ? e.dark : e[half]);
