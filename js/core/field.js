// Field layout in millimeters. The origin is the center of the field, x points at the blue
// alliance station, y points at the far wall when red is on the left, and z is up.

export const QUADRANTS = ['red1', 'red2', 'blue1', 'blue2'];
/** The five places a referee counts separately: four quadrants and the Midfield's center goal. */
export const ZONES = [...QUADRANTS, 'center'];

export const zoneName = { red1: 'Red Q1', red2: 'Red Q2', blue1: 'Blue Q1', blue2: 'Blue Q2', center: 'Midfield' };

/** Direction from the center of the field to each quadrant's wall. */
export const outward = {
  red1: { x: -1, y: 0 }, red2: { x: 0, y: -1 }, blue1: { x: 1, y: 0 }, blue2: { x: 0, y: 1 },
};

const goal = (zone, kind, x, y) => ({
  zone, kind, x, y,
  height: kind === 'center' ? 222.7 : kind === 'neutral' ? 146.5 : 82.5,
  name: { center: 'Center goal', neutral: 'Neutral goal', red: 'Red goal', blue: 'Blue goal' }[kind],
});

export const GOALS = {
  center: goal('center', 'center', 0, 0),
  red1Neutral: goal('red1', 'neutral', -1200, 600), red1Alliance: goal('red1', 'red', -1200, -600),
  red2Neutral: goal('red2', 'neutral', 600, -1200), red2Alliance: goal('red2', 'red', -600, -1200),
  blue1Neutral: goal('blue1', 'neutral', 1200, -600), blue1Alliance: goal('blue1', 'blue', 1200, 600),
  blue2Neutral: goal('blue2', 'neutral', -600, 1200), blue2Alliance: goal('blue2', 'blue', 600, 1200),
};
export const GOAL_IDS = Object.keys(GOALS);

export const isQuadrant = (zone) => zone !== 'center';
export const goalsIn = (zone) => GOAL_IDS.filter((id) => GOALS[id].zone === zone);

/** The same goals in the order you see them standing in the middle of the field and facing this wall. */
export function goalsLeftToRight(zone) {
  if (!isQuadrant(zone)) return goalsIn(zone);
  const out = outward[zone];
  const across = (id) => GOALS[id].x * out.y - GOALS[id].y * out.x;
  return goalsIn(zone).sort((a, b) => across(a) - across(b));
}

export const SIZE = {
  // Outside top corner of the perimeter wall, where the corner handles go. The portable wall is
  // 1834 and the metal wall 1816, so this sits between them.
  rimHalfWidth: 1826, rimHeight: 292, floorHalfWidth: 1783, pinHalfHeight: 82.5,
  // The middle of a toggle, how wide each of its three sides is, and how long it is.
  toggleOut: 1804, toggleHeight: 325, toggleSide: 56, toggleHalfLength: 328,
};

/**
 * A toggle is a bar with a red, a blue and a yellow side, lying on top of the wall. One side faces straight out of
 * the field, one down into it, and one up into it. That last one is the toggle's color. On red's half of the field, red
 * is on the outside when the toggle is yellow, and on blue's half blue is (Appendix A). So every color it can be set to
 * comes with its own color on the outside, and that is all someone standing right behind it can see.
 */
export function toggleSides(quadrant, color) {
  const own = quadrant.startsWith('red') ? 'red' : 'blue', other = own === 'red' ? 'blue' : 'red';
  const outside = color === 'yellow' ? own : color === own ? other : 'yellow';
  return { inside: color, outside, under: ['red', 'blue', 'yellow'].find((c) => c !== color && c !== outside) };
}
