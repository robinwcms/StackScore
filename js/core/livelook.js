// One look through the live camera: find the field, read the goals and rollers, and say how much of
// each goal is in the picture. The photo reader is used as it is.
import { analyze, roomAbove } from './analyzer.js';
import { RIM_CORNERS, sortCorners } from './camera.js';
import { newTrack, track } from './finder.js';

export { newTrack };

/** Returns { state, reading }. reading is null when the phone doesn't know where it is, and then nothing may change. */
export function takeLook(state, image, options) {
  const { place, state: next } = track(state, image, options);
  if (!place) return { state: next, reading: null };
  // The reader wants the four wall corners. They can be far outside the picture, so work them out.
  const corners = RIM_CORNERS.map((c) => place.camera.project(c));
  if (corners.includes(null)) return { state: next, reading: null };
  const result = analyze(image, corners, null, sortCorners(corners).indexOf(corners[0]));
  if (!result) return { state: next, reading: null };
  const goals = Object.fromEntries(Object.entries(result.goals).map(([id, goal]) => [id, { ...goal, room: roomAbove(id, image, result.camera) }]));
  return { state: next, reading: { goals, toggles: result.toggles } };
}
