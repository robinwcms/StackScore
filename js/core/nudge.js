// Moves a corner handle a little at a time, for anyone who can't drag it precisely.
// Positions are fractions of the photo, from its top left.

export const DIRECTIONS = ['left', 'up', 'down', 'right'];

/** How far outside the photo a handle may go, for a corner that got cut off. */
export const SLACK = 0.12;
const clamp = (v) => Math.min(Math.max(v, -SLACK), 1 + SLACK);
export const clampCorner = (p) => ({ x: clamp(p.x), y: clamp(p.y) });

export function nudge(p, direction, step) {
  const dx = { left: -step, right: step }[direction] ?? 0, dy = { up: -step, down: step }[direction] ?? 0;
  return clampCorner({ x: p.x + dx, y: p.y + dy });
}

/** For screen readers, for example "24.5 percent from the left, 34 percent from the top". */
export function describeCorner(p) {
  const percent = (tenths) => `${tenths / 10} percent`;
  const place = (value, start, end) => {
    const tenths = Math.round(value * 1000);
    if (tenths < 0) return `${percent(-tenths)} past the ${start} edge`;
    if (tenths > 1000) return `${percent(tenths - 1000)} past the ${end} edge`;
    return `${percent(tenths)} from the ${start}`;
  };
  return `${place(p.x, 'left', 'right')}, ${place(p.y, 'top', 'bottom')}`;
}
