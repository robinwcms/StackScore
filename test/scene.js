// A made-up match that can be filmed from anywhere, so the tests can look at the field from every side and know the right answer.
// Distances are in millimeters on the field, see js/core/field.js.
import { FieldCamera, add, dot, length, times, vec } from '../js/core/camera.js';
import { GOALS, GOAL_IDS, QUADRANTS, outward } from '../js/core/field.js';
import { endsOpen } from '../js/core/scoring.js';

const PAINT = { red: [205, 32, 48], blue: [25, 130, 210], yellow: [238, 205, 45], hidden: [70, 73, 80], black: [28, 28, 30], clear: [205, 205, 205], white: [222, 222, 222], washed: [226, 222, 196], dim: [150, 151, 154] };
/** The side of a toggle that faces out of the field when one color faces up and into it, from Appendix A of the manual. */
export const FACES_OUT = { red: { yellow: 'red', red: 'blue', blue: 'yellow' }, blue: { yellow: 'blue', blue: 'red', red: 'yellow' } };
export const sideOf = (quadrant) => (quadrant.startsWith('red') ? 'red' : 'blue');

/** Random numbers that are the same every time. */
export function dice(seed) {
  let state = (Math.imul(seed + 1, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b) => a + (b - a) * next(), chance = (p) => next() < p, pick = (list) => list[Math.floor(next() * list.length)];
  return { next, between, chance, pick };
}

const unit = (v) => times(v, 1 / (length(v) || 1));
const cross = (a, b) => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

// The match

/** A stack that can really be built: pins inside each other's cups, where one of the two halves in a cup is hidden. */
function stackOn(kind, r) {
  const pins = kind === 'center' ? 2 + Math.floor(r.next() * 4) : kind === 'neutral' ? 1 + Math.floor(r.next() * 4) : Math.floor(r.next() * 4), halves = [];
  for (let i = 0; i < pins; i++) {
    let [low, high] = r.pick([['red', 'yellow'], ['blue', 'yellow'], ['yellow', 'yellow'], ['red', 'blue']]);
    if (r.chance(0.5)) [low, high] = [high, low];
    if (!i && (kind === 'center' || kind === 'neutral')) low = high = 'yellow'; // these goals start with one
    if (i) { if (r.chance(0.5)) halves[halves.length - 1] = 'hidden'; else low = 'hidden'; }
    halves.push(low, high);
  }
  return halves.slice(pins ? 1 : 0); // the lowest half sits inside the goal
}

/**
 * robots: where they stand, as [x, y, alliance]. cups: standing on the floor, as [x, y, the color of the pin in it, or null].
 * stacks and toggles replace the ones that were rolled. A half that is null in a stack leaves a gap, 'washed' is one that daylight has made nearly
 * white, and 'dim' is something only a little darker than the floor. tape: false for a practice field without lines.
 * room: the color of the floor around the field. shade: how bright the field itself is, 1 is normal.
 * people: who else is there, as [x, y, color of the shirt]. screens: where a screen on a thin stand is, seen from behind. glare: bright lamps make the clear halves of cups milky, and the gray ones nearly as bright as the floor.
 */
export function makeMatch(seed, { robots = [], stacks = {}, toggles = {}, cups = [], people = [], screens = [], tape = true, glare = false, room = [80, 68, 64], shade = 1 } = {}) {
  const r = dice(seed), match = { tape, glare, room, shade, robots: robots.map(([x, y, side], i) => makeRobot(dice(seed * 31 + i), x, y, side)), cups, loose: [], people: [], screens };
  match.stacks = Object.fromEntries(GOAL_IDS.map((id) => [id, stacks[id] ?? stackOn(GOALS[id].kind, r)]));
  match.toggles = Object.fromEntries(QUADRANTS.map((q) => [q, toggles[q] ?? r.pick(['red', 'blue', 'yellow'])]));
  const taken = (x, y) => GOAL_IDS.some((id) => Math.hypot(GOALS[id].x - x, GOALS[id].y - y) < 170) || match.robots.some((b) => Math.hypot(b.x - x, b.y - y) < 340);
  for (let i = 0; i < 22; i++) {
    const x = r.between(-1650, 1650), y = r.between(-1650, 1650), turn = r.between(0, 6.28), colors = r.pick([['red', 'yellow'], ['blue', 'yellow'], ['yellow', 'yellow'], ['red', 'blue']]);
    if (!taken(x, y)) match.loose.push({ x, y, turn, colors });
  }
  for (let i = 0; i < 6; i++) {
    const a = r.between(0, 6.28), out = r.between(2300, 4200) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    match.people.push({ x: out * Math.cos(a), y: out * Math.sin(a), turn: a, shirt: [r.between(20, 220), r.between(20, 220), r.between(20, 220)] });
  }
  for (const [x, y, shirt] of people) match.people.push({ x, y, turn: Math.atan2(y, x), shirt: PAINT[shirt] });
  match.light = { exposure: r.between(0.75, 1.1), tint: [r.between(0.92, 1.1), 1, r.between(0.88, 1.08)], from: unit(vec(0.3, -0.2, 1)) };
  return match;
}

const HALF = 215, PLATE = 62; // half a robot's width, and half a license plate's
/** parts and plates: boxes around the robot's middle, [x, y, half their size in x and in y, from z, to z, color]. */
function makeRobot(r, x, y, side) {
  const gray = () => { const v = r.chance(0.5) ? r.between(18, 60) : r.between(105, 205); return [v, v, v]; }, parts = [], tall = 330, tower = r.between(80, 140);
  for (const s of [-1, 1]) {
    parts.push([s * (HALF - 25), 0, 25, HALF, 20, 95, gray()], [0, s * (HALF - 14), HALF, 14, 45, 80, gray()]);
    for (const back of [-60, 0]) parts.push([s * tower, back, 13, 13, 90, tall, gray()]);
  }
  parts.push([0, 0, HALF - 30, HALF * 0.6, 60, 90, gray()], [0, -60, tower, 12, tall - 30, tall, gray()]);
  // Real ones are packed with metal, motors and wires.
  for (let i = 0; i < 95; i++) {
    const long = r.between(14, 95), thin = r.between(6, 22), [w, d] = r.chance(0.5) ? [long, thin] : [thin, long], z = r.between(45, tall * r.between(0.35, 1));
    parts.push([r.between(w - HALF, HALF - w), r.between(d - HALF, HALF - d), w, d, z, z + r.between(8, 45), gray()]);
  }
  parts.push([0, 0, HALF, HALF, 0, 1, [48, 48, 50]]); // the shade under it
  const plates = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([a, b]) => [a * (HALF + 4), b * (HALF + 4), a ? 4 : PLATE, a ? PLATE : 4, 130, 192, side]);
  return { x, y, turn: r.between(0, 1.5), side, parts, plates };
}

// Filming it

/** eye: where the phone is. aim: what it points at. lens: focal length as a share of the picture's longest side. */
export function cameraAt(eye, aim, { width, height, lens = 0.75, roll = 0 }) {
  const ahead = unit(add(aim, times(eye, -1))), level = unit(cross(ahead, vec(0, 0, 1))), below = cross(ahead, level);
  const right = add(times(level, Math.cos(roll)), times(below, Math.sin(roll))), down = cross(ahead, right);
  return new FieldCamera(right, down, ahead, vec(-dot(right, eye), -dot(down, eye), -dot(ahead, eye)), lens * Math.max(width, height), { x: width / 2, y: height / 2 });
}

/** Returns { width, height, data }, like ImageData. */
export function film(match, camera, width, height) {
  const { r1, r2, r3, focal, center } = camera, eye = camera.position, { from, exposure, tint } = match.light;
  const color = new Float32Array(width * height * 3), near = new Float32Array(width * height); // near: 1 / distance
  const ray = (x, y) => { const a = (x - center.x) / focal, b = (y - center.y) / focal; return vec(r3.x + r1.x * a + r2.x * b, r3.y + r1.y * a + r2.y * b, r3.z + r1.z * a + r2.z * b); };
  const later = []; // what light shines through is drawn last, from far to near
  const [cupGray, milky] = match.glare ? [[104, 106, 110], 0.6] : [PAINT.hidden, 0.18];

  /** One flat piece with straight edges. cover: how little of what is behind it shows. */
  const face = (points, paint, cover = 1) => {
    let normal = unit(cross(add(points[1], times(points[0], -1)), add(points.at(-1), times(points[0], -1))));
    const toEye = add(eye, times(points[0], -1));
    if (dot(normal, toEye) < 0) normal = times(normal, -1);
    const away = -dot(normal, toEye), light = 0.62 + 0.42 * Math.max(0, dot(normal, from));
    if (Math.abs(away) < 1e-6) return;
    const seen = points.map((p) => vec(dot(r1, p) + camera.t.x, dot(r2, p) + camera.t.y, dot(r3, p) + camera.t.z)), clipped = [];
    seen.forEach((p, i) => {
      const q = seen[(i + 1) % seen.length];
      if (p.z >= 60) clipped.push(p);
      if ((p.z >= 60) !== (q.z >= 60)) clipped.push(add(p, times(add(q, times(p, -1)), (60 - p.z) / (q.z - p.z))));
    });
    if (clipped.length < 3) return;
    const at = clipped.map((p) => [center.x + (focal * p.x) / p.z, center.y + (focal * p.y) / p.z]), rows = at.map((p) => p[1]);
    for (let y = Math.max(0, Math.ceil(Math.min(...rows) - 0.5)); y <= Math.min(height - 1, Math.floor(Math.max(...rows) - 0.5)); y++) {
      const crossings = at.flatMap(([ax, ay], i) => { const [bx, by] = at[(i + 1) % at.length]; return (ay <= y + 0.5) !== (by <= y + 0.5) ? [ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax)] : []; });
      const start = Math.max(0, Math.ceil(Math.min(...crossings) - 0.5)), end = Math.min(width - 1, Math.floor(Math.max(...crossings) - 0.5));
      if (start > end) continue;
      const first = dot(normal, ray(start + 0.5, y + 0.5)) / away, step = dot(normal, ray(start + 1.5, y + 0.5)) / away - first;
      for (let x = start; x <= end; x++) {
        const i = y * width + x, distance = first + step * (x - start);
        if (distance <= near[i]) continue;
        for (let k = 0; k < 3; k++) color[i * 3 + k] += (paint[k] * light - color[i * 3 + k]) * cover;
        if (cover === 1) near[i] = distance;
      }
    }
  };
  const box = (x, y, turn, w, d, low, high, paint) => {
    const c = Math.cos(turn), s = Math.sin(turn), p = (a, b, z) => vec(x + a * c - b * s, y + a * s + b * c, z);
    if (eye.z > high) face([p(-w, -d, high), p(w, -d, high), p(w, d, high), p(-w, d, high)], paint);
    for (const [[a, b], [e, f], nx, ny] of [[[-w, -d], [w, -d], s, -c], [[w, -d], [w, d], c, s], [[w, d], [-w, d], -s, c], [[-w, d], [-w, -d], -c, -s]]) {
      const corner = p(a, b, low);
      if ((eye.x - corner.x) * nx + (eye.y - corner.y) * ny > 0) face([corner, p(e, f, low), p(e, f, high), p(a, b, high)], paint);
    }
  };
  /** A round piece from one place to another, for example half a pin. */
  const cone = (a, b, wideA, wideB, paint, cover = 1) => {
    const axis = unit(add(b, times(a, -1))), u = unit(cross(axis, Math.abs(axis.z) > 0.9 ? vec(1, 0, 0) : vec(0, 0, 1))), v = cross(axis, u);
    const ring = (middle, wide) => Array.from({ length: 12 }, (_, i) => add(middle, add(times(u, wide * Math.cos((i * Math.PI) / 6)), times(v, wide * Math.sin((i * Math.PI) / 6)))));
    const one = ring(a, wideA), two = ring(b, wideB);
    one.forEach((p, i) => {
      const j = (i + 1) % 12, middle = times(add(p, two[j]), 0.5), out = add(add(middle, times(a, -1)), times(axis, -dot(add(middle, times(a, -1)), axis)));
      if (dot(out, add(eye, times(middle, -1))) > 0) face([p, one[j], two[j], two[i]], paint, cover);
    });
    if (dot(axis, add(eye, times(b, -1))) > 0) face(two, paint, cover);
    if (dot(axis, add(eye, times(a, -1))) < 0) face(one, paint, cover);
  };

  drawRoom(match, { width, height, eye, ray, color, near });
  // Nobody stands right in front of the phone.
  for (const { x, y, turn, shirt } of match.people.filter((p) => Math.hypot(p.x - eye.x, p.y - eye.y) > 2000)) { box(x, y, turn, 80, 150, 0, 800, [40, 42, 58]); box(x, y, turn, 105, 190, 800, 1400, shirt); box(x, y, turn, 85, 70, 1450, 1680, [190, 145, 120]); }
  for (const [x, y] of match.screens) { box(x, y, Math.PI / 2, 20, 20, 0, 500, [30, 30, 34]); box(x, y, Math.PI / 2, 25, 260, 480, 800, [36, 36, 40]); }
  drawWalls(match, { eye, face, later });
  for (const { x, y, turn, colors } of match.loose) {
    const end = (s) => vec(x + s * 82 * Math.cos(turn), y + s * 82 * Math.sin(turn), 27);
    cone(end(-1), end(0), 18, 27, PAINT[colors[0]]); cone(end(0), end(1), 27, 18, PAINT[colors[1]]);
  }
  for (const { x, y, turn, parts, plates } of match.robots) {
    const c = Math.cos(turn), s = Math.sin(turn);
    for (const [dx, dy, w, d, low, high, paint] of [...parts, ...plates]) box(x + dx * c - dy * s, y + dx * s + dy * c, turn, w, d, low, high, PAINT[paint] ?? paint);
  }
  for (const [x, y, color] of match.cups) { cone(vec(x, y, 0), vec(x, y, 140), 36, 36, PAINT.hidden); if (color) cone(vec(x, y, 140), vec(x, y, 200), 25, 18, PAINT[color]); }
  for (const id of GOAL_IDS) {
    const { x, y, height: rim, kind } = GOALS[id], body = PAINT[kind] ?? PAINT.black, at = (z) => vec(x, y, z);
    const clearHalf = (z) => later.push([Math.hypot(eye.x - x, eye.y - y), () => cone(at(z), at(z + 82.5), 36, 36, PAINT.clear, milky)]);
    cone(at(0), at(rim * 0.6), 78, 74, body); cone(at(rim * 0.6), at(rim), 60, 44, body);
    match.stacks[id].forEach((half, i, halves) => {
      const z = rim + i * 82.5, low = i % 2 === 0;
      if (half === null) return;
      if (half === 'hidden') {
        cone(at(z), at(z + 82.5), 36, 36, cupGray);
        if (i === halves.length - 1 && endsOpen(halves)) clearHalf(z + 82.5);
        return;
      }
      cone(at(z), at(z + 82.5), low ? 27 : 18, low ? 18 : 27, PAINT[half]);
      if (halves[low ? i + 1 : i - 1] === 'hidden') clearHalf(z);
    });
  }
  for (const [, draw] of later.sort((a, b) => b[0] - a[0])) draw();

  // What a phone makes of it: a bit soft, and never quite the right colors.
  const data = new Uint8ClampedArray(width * height * 4).fill(255), noise = dice(7), row = width * 3;
  for (let i = 0; i < width * height; i++) {
    for (let k = 0; k < 3; k++) {
      const c = i * 3 + k, soft = (color[c] * 2 + (color[c - 3] ?? color[c]) + (color[c + 3] ?? color[c]) + (color[c - row] ?? color[c]) + (color[c + row] ?? color[c])) / 6;
      data[i * 4 + k] = soft * exposure * tint[k] + (noise.next() - 0.5) * 8;
    }
  }
  return { width, height, data };
}

/**
 * What a phone sees when it films a picture from a screen: pale, and a bit soft. When the phone isn't straight in front of it, everything leans and looks too tall.
 * light: how brightly the screen shines, for each color. From about 5 the gray floor is nearly as bright as white.
 */
export function onScreen({ width, height, data }, { lean = 0, tall = 1, light = [3.1, 3.1, 3.1] } = {}) {
  const out = new Uint8ClampedArray(data.length).fill(255), glow = light.map((k) => Array.from({ length: 256 }, (_, v) => 255 * (0.12 + 0.88 * (1 - Math.exp(-k * (v / 255) ** 1.5)))));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const up = (y - height / 2) / tall, from = [Math.round(x + lean * up), Math.round(height / 2 + up)], sum = [0, 0, 0];
    for (const [dx, dy] of [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
      const at = (Math.min(Math.max(from[1] + dy, 0), height - 1) * width + Math.min(Math.max(from[0] + dx, 0), width - 1)) * 4;
      for (let k = 0; k < 3; k++) sum[k] += glow[k][data[at + k]] / 9;
    }
    out.set(sum, (y * width + x) * 4);
  }
  return { width, height, data: out };
}

/** The gray tiles with their tape, and the floor and wall of the room around them. */
function drawRoom(match, { width, height, eye, ray, color, near }) {
  const tile = 1783 / 3, seam = (v) => Math.abs(v - tile * Math.round(v / tile)) < 4;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const d = ray(x + 0.5, y + 0.5);
      let paint = [92, 78, 74];
      if (d.z < -1e-6) {
        const far = -eye.z / d.z, px = eye.x + d.x * far, py = eye.y + d.y * far, ax = Math.abs(px), ay = Math.abs(py);
        if (ax < 1783 && ay < 1783) {
          // The Midfield, one line on one diagonal, the doubled Autonomous Line on the other, and the loading zones in the corners.
          const lines = match.tape && (Math.abs(ax + ay - 600) < 17 || (ax + ay > 600 && Math.abs(px - py) < 17) || (ax + ay > 600 && Math.abs(Math.abs(px + py) - 34) < 17));
          const zone = match.tape && ax > 1183 && ay > 1183 && (ax < 1201 || ay < 1201);
          paint = lines ? PAINT.white : zone ? PAINT[px < 0 ? 'red' : 'blue'] : seam(px) || seam(py) ? [104, 104, 105] : [128, 128, 129];
          if (match.shade !== 1) paint = paint.map((v) => v * match.shade);
        } else paint = match.room;
        near[i] = 1 / far;
      }
      color.set(paint, i * 3);
    }
  }
}

/** The clear walls with their checkered tape and white rims, and a toggle on each. */
function drawWalls(match, { eye, face, later }) {
  const IN = 1783, OUT = 1826;
  for (const q of QUADRANTS) {
    const o = outward[q], p = (out, along, z) => vec(o.x * out - o.y * along, o.y * out + o.x * along, z), away = eye.x * o.x + eye.y * o.y;
    later.push([Math.hypot(eye.x - o.x * 1800, eye.y - o.y * 1800), () => face([p(1800, -OUT, 0), p(1800, OUT, 0), p(1800, OUT, 232), p(1800, -OUT, 232)], PAINT.clear, 0.22)]);
    if (away < IN) {
      face([p(IN, -IN, 232), p(IN, IN, 232), p(IN, IN, 292), p(IN, -IN, 292)], PAINT.white);
      for (let i = -47; i < 47; i++) { const low = i & 1 ? 232 : 252; face([p(IN - 1, i * 38, low), p(IN - 1, (i + 1) * 38, low), p(IN - 1, (i + 1) * 38, low + 20), p(IN - 1, i * 38, low + 20)], PAINT.black); }
    } else face([p(OUT, -OUT, 232), p(OUT, OUT, 232), p(OUT, OUT, 292), p(OUT, -OUT, 292)], PAINT.white);
    face([p(IN, -OUT, 292), p(IN, OUT, 292), p(OUT, OUT, 292), p(OUT, -OUT, 292)], PAINT.white);

    // A bar with three sides. Its color is the side that faces up and into the field.
    const up = match.toggles[q], out = FACES_OUT[sideOf(q)][up], down = ['red', 'blue', 'yellow'].find((c) => c !== up && c !== out);
    const edge = [1766.5, 330], top = [1816.7, 359], bottom = [1816.7, 301], side = ([a, z], [b, y], paint) => face([p(a, -328, z), p(a, 328, z), p(b, 328, y), p(b, -328, y)], PAINT[paint]);
    const above = (eye.z - 330) * 0.866, inward = (away - 1766.5) * 0.5;
    if (above - inward > 0) side(edge, top, up);
    if (away > 1816.7) side(top, bottom, out);
    if (-above - inward > 0) side(edge, bottom, down);
    for (const end of [-328, 328]) face([edge, top, bottom].map(([a, z]) => p(a, end, z)), PAINT.black);
  }
}
