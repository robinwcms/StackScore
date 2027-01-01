// One look through the camera: find the field, read what is on it, and say where in the picture it is.
import { readField } from './analyzer.js';
import { vec } from './camera.js';
import { cleared } from './colors.js';
import { GOALS, GOAL_IDS, QUADRANTS, SIZE, outward } from './field.js';
import { newTrack, track } from './finder.js';
import { robotsSeen } from './match.js';

/**
 * quarter: how many quarter turns clockwise put the camera picture upright. lost: looks in a row without the field.
 * clear: whether the field was found with the colors of the picture taken back to normal, see cleared(). other: where the search without that is, or with it.
 */
export const newLook = () => ({ track: newTrack(), other: newTrack(), clear: false, quarter: 0, lost: 0 });

/** Returns { state, reading, marks }. reading and marks are null when the phone doesn't know where it is, and then nothing may change. */
export function takeLook({ track: main, other, clear, quarter, lost }, image) {
  // While it's lost, every third look is with the colors taken back to normal. On a computer screen the field can't be found without that.
  // Once it's found that way, it's the other way around.
  const { last } = main, swap = !last && lost % 3 === 1, tries = swap ? other.missed : main.missed;
  // A phone held sideways with its rotation locked sends pictures that lie on their side. While it's lost, try that now and then, and also upside down.
  const side = !last && tries % 4 === 3 ? [0, 3, 1, 2].filter((q) => q !== quarter)[(tries >> 2) % 3] : quarter;
  const picture = side ? turned(image, side) : image, colors = swap !== clear ? cleared(picture, { camera: last?.exact, second: (tries >> 3) % 2 === 1 }) : picture;
  const { place, state: after } = track(swap ? other : main, colors);
  if (!place && !after.last) return { state: { ...(swap ? { track: main, other: after } : { track: after, other }), clear, quarter, lost: lost + 1 }, reading: null, marks: null };
  const state = { track: after, other: newTrack(), clear: swap !== clear, quarter: place ? side : quarter, lost: 0 };
  if (!place) return { state, reading: null, marks: null };
  const reading = readField(picture, place.exact);
  return { state, reading, marks: { ...marksFor(reading.camera, picture), quarter: side } };
}

/** The picture turned clockwise by one, two or three quarters. */
function turned({ width: w, height: h, data }, quarter) {
  const from = new Uint32Array(data.buffer, data.byteOffset, w * h);
  if (quarter === 2) return { width: w, height: h, data: new Uint8ClampedArray(from.slice().reverse().buffer) };
  const to = new Uint32Array(w * h);
  for (let y = 0, i = 0; y < w; y++) for (let x = 0; x < h; x++, i++) to[i] = from[quarter === 1 ? (h - 1 - x) * w + y : x * w + w - 1 - y];
  return { width: h, height: w, data: new Uint8ClampedArray(to.buffer) };
}

/** Rings around the robots' places on the floor. Half their width and height comes from how the floor lies in the picture. */
export function robotMarks(match, camera) {
  const right = camera.r1, across = Math.hypot(right.x, right.y), [ux, uy] = [right.x / across, right.y / across];
  return robotsSeen(match).flatMap(({ x, y, side }) => {
    const [middle, beside, behind] = [[0, 0], [ux, uy], [-uy, ux]].map(([dx, dy]) => camera.project(vec(x + dx * 280, y + dy * 280, 0)));
    return middle && beside && behind ? [{ x: middle.x, y: middle.y, wide: Math.hypot(beside.x - middle.x, beside.y - middle.y), tall: Math.hypot(behind.x - middle.x, behind.y - middle.y), side }] : [];
  });
}

/**
 * Where to draw, in pixels of the picture once it's upright.
 * goals: the middle of each goal's rim, half its width, and how tall half a pin is there. toggles: both ends, just above it.
 */
function marksFor(camera, { width, height }) {
  const inside = (p) => p !== null && p.x > 0 && p.y > 0 && p.x < width && p.y < height, goals = {}, toggles = {};
  const right = camera.r1, across = Math.hypot(right.x, right.y);
  for (const id of GOAL_IDS) {
    const { x, y, height: rim } = GOALS[id], top = camera.project(vec(x, y, rim)), above = camera.project(vec(x, y, rim + SIZE.pinHalfHeight));
    const side = camera.project(vec(x + (right.x / across) * 72, y + (right.y / across) * 72, rim));
    if (inside(top) && above && side) goals[id] = { x: top.x, y: top.y, wide: Math.hypot(side.x - top.x, side.y - top.y), tall: Math.hypot(above.x - top.x, above.y - top.y) };
  }
  for (const q of QUADRANTS) {
    const { x, y } = outward[q], at = SIZE.floorHalfWidth + 15, ends = [-1, 1].map((s) => camera.project(vec(x * at - y * s * SIZE.toggleHalfLength, y * at + x * s * SIZE.toggleHalfLength, 440)));
    if (ends.every(inside)) toggles[q] = ends;
  }
  return { width, height, goals, toggles };
}
