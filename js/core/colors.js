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

/** The color of the gray floor tiles, when it's known where the phone is. Null when too little of the floor is in the picture. */
function floorFrom(image, camera) {
  const channels = [[], [], []];
  for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) {
    const at = pixelIndex(image, camera.project(vec((i / 47 - 0.5) * 3300, (j / 47 - 0.5) * 3300, 0)));
    if (at >= 0) for (let k = 0; k < 3; k++) channels[k].push(image.data[at + k]);
  }
  return channels[0].length > 200 ? channels.map((c) => c.sort((a, b) => a - b)[Math.floor(c.length / 2)]) : null;
}

export class ColorReader {
  /** The foam tiles are neutral gray, so whatever tint they have in the photo is the lighting. */
  constructor(image, camera) {
    this.data = image.data;
    this.gain = [1, 1, 1];
    this.floor = 130;   // brightness of the gray floor tiles, 0 to 255
    const middle = floorFrom(image, camera);
    if (!middle) return;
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

// A computer screen filmed by a phone has pale colors: black is gray, and the gray floor is nearly as bright as white, and often bluish.
// A lamp right above the field does the same, only less. But black and the floor are always in the picture, and what they should look
// like is known. So the colors can be taken back to normal before anything is read.
const SQUARE = 16, NORMAL = 0.55, CURVE = 1.45; // the size of the squares in pixels, how bright the floor is in a normal picture, and the bend of a screen's colors

/**
 * The same picture with black and the floor as they are in a normal one. camera: where the phone is, if that's known. Then it's also known where the floor is.
 * second: take the second best guess for the floor's color, when it isn't known. `pale` tells whether black was so gray that this must be a screen.
 */
export function cleared(image, { camera = null, second = false } = {}) {
  const found = levels(image, camera && floorFrom(image, camera), second);
  if (!found) return image;
  const { data } = image, out = new Uint8ClampedArray(data.length), tables = found.map(({ black, floor }) => {
    // A screen gives off less and less more light the brighter a color gets. This is that the other way around.
    const back = (v) => -Math.log(1 - Math.min(Math.max((v - black) / (255 - black), 0), 0.995)), most = back(floor) / NORMAL ** CURVE;
    return Uint8ClampedArray.from({ length: 256 }, (_, v) => 255 * (back(v) / most) ** (1 / CURVE));
  });
  for (let i = 0; i < data.length; i += 4) {
    out[i] = tables[0][data[i]]; out[i + 1] = tables[1][data[i + 1]]; out[i + 2] = tables[2][data[i + 2]]; out[i + 3] = 255;
  }
  const sum = (what) => found.reduce((n, color) => n + color[what], 0);
  return { width: image.width, height: image.height, data: out, pale: sum('black') > 0.04 * sum('floor') };
}

/** How bright black and the floor are in this picture, for each color. The floor is the pale color that is most common around colored things, unless it's known. */
function levels({ width, height, data }, known, second) {
  const columns = Math.ceil(width / SQUARE), rows = Math.ceil(height / SQUARE), colored = new Uint16Array(columns * rows), near = new Uint8Array(columns * rows);
  const square = (x, y) => Math.trunc(y / SQUARE) * columns + Math.trunc(x / SQUARE);
  for (let y = 1; y < height; y += 2) for (let x = 1; x < width; x += 2) {
    const i = (y * width + x) * 4, high = Math.max(data[i], data[i + 1], data[i + 2]), low = Math.min(data[i], data[i + 1], data[i + 2]);
    if (high > 70 && high - low > 0.45 * high) colored[square(x, y)] += 1;
  }
  colored.forEach((n, i) => {
    if (n < 5) return;
    for (const row of [-1, 0, 1]) for (const column of [-1, 0, 1]) { const c = (i % columns) + column, r = Math.trunc(i / columns) + row; if (c >= 0 && c < columns && r >= 0 && r < rows) near[r * columns + c] = 1; }
  });
  const counts = [0, 1, 2].map(() => new Uint32Array(256)), bins = new Uint32Array(4096), pale = [];
  let all = 0;
  for (let y = 1; y < height; y += 3) for (let x = 1; x < width; x += 3) {
    if (!near[square(x, y)]) continue;
    const i = (y * width + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2], high = Math.max(r, g, b), low = Math.min(r, g, b);
    counts[0][r] += 1; counts[1][g] += 1; counts[2][b] += 1; all += 1;
    if (high > 60 && high < 252 && high - low < 0.4 * high) { bins[(r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)] += 1; pale.push(i); }
  }
  if (pale.length < 200) return null;
  const parts = (bin) => [bin >> 8, (bin >> 4) & 15, bin & 15];
  /** The most common one, and bright ones come first. not: one that it can't be, nor anything close to it. */
  const common = (not) => {
    let best = null, most = 0;
    for (let bin = 0; bin < 4096; bin++) {
      if (!bins[bin] || (not && parts(bin).every((v, k) => Math.abs(v - not[k]) < 2))) continue;
      const sum = [1, -1, 16, -16, 256, -256, 273, -273].reduce((n, step) => n + (bins[bin + step] ?? 0), 2 * bins[bin]) * Math.max(...parts(bin));
      if (sum > most) { most = sum; best = parts(bin); }
    }
    return best;
  };
  const first = common(), middle = ((second && common(first)) || first).map((v) => (v + 0.5) * 16), alike = pale.filter((i) => [0, 1, 2].every((k) => Math.abs(data[i + k] - middle[k]) < 22));
  return [0, 1, 2].map((k) => {
    const floor = known?.[k] ?? alike.map((i) => data[i + k]).sort((a, b) => a - b)[alike.length >> 1];
    let black = 0;
    for (let sum = counts[k][0]; sum < all * 0.01 && black < 255; sum += counts[k][black]) black += 1;
    return { floor, black: Math.min(0.9 * black, floor - 30) };
  });
}
