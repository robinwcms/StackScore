// One match: the score sheet plus how each part of it was read. Every function returns a new
// card and leaves the old one alone.
import { GOAL_IDS, GOALS, QUADRANTS, goalsIn, isQuadrant } from './field.js';
import { adding, canAddColor, newState, removing, sameCount, stackOf, toggleOf } from './scoring.js';

// `handling` is what a person has done with a value. Photos only change it while it is 'untouched'.
//   held      The other goal in this quadrant was counted by hand. Someone may have counted the whole
//             quadrant there, so photos leave this goal alone, but nobody has checked it.
//   approved  Someone said the reading looks right.
//   edited    Someone changed it.
const blank = { note: null, confidence: 0, photo: null, crop: null, handling: 'untouched' };

export const newCard = () => ({
  state: newState(),
  goals: {},        // goal id -> info like `blank`
  toggles: {},      // quadrant -> info like `blank`
  readings: {},     // photo number -> everything that photo said, so the sheet can be worked out again
  photoCount: 0,
  robotsEntered: false,
});

export const isChecked = (info) => info?.handling === 'approved' || info?.handling === 'edited';
export const infoNeedsLook = (info) => !!info && !isChecked(info) && info.note !== null;

/** Adds one photo's readings, replacing anything the same photo said before. */
export function applyPhoto(card, analysis, photo) {
  return combineReadings({
    ...card,
    photoCount: Math.max(card.photoCount, photo + 1),
    readings: { ...card.readings, [photo]: { goals: analysis.goals, toggles: analysis.toggles } },
  });
}

/**
 * Forgets what a photo said, for example before reading it again turned the other way.
 * Edits stay, but "looks right" was about the forgotten reading, so it goes too.
 */
export function forgetPhoto(card, photo) {
  const readings = { ...card.readings }, goals = { ...card.goals }, toggles = { ...card.toggles };
  delete readings[photo];
  for (const id of GOAL_IDS) {
    if (goals[id]?.photo !== photo || goals[id].handling !== 'approved') continue;
    const neighborEdited = goalsIn(GOALS[id].zone).some((other) => goals[other]?.handling === 'edited');
    goals[id] = { ...goals[id], handling: neighborEdited ? 'held' : 'untouched' };
  }
  for (const q of QUADRANTS) {
    if (toggles[q]?.photo === photo && toggles[q].handling === 'approved') toggles[q] = { ...toggles[q], handling: 'untouched' };
  }
  return combineReadings({ ...card, readings, goals, toggles });
}

/** Works out every value again from all the photos, keeping what people entered. */
function combineReadings(card) {
  const goals = { ...card.goals }, toggles = { ...card.toggles };
  const stacks = { ...card.state.stacks }, colors = { ...card.state.toggles };
  const photos = Object.keys(card.readings).map(Number).sort((a, b) => a - b);

  const settle = (infos, values, id, best, differs) => {
    const old = infos[id] ?? blank;
    if (old.handling === 'untouched') {
      if (best) { infos[id] = best.info; values[id] = best.value; } else { delete infos[id]; delete values[id]; }
    } else if (best && old.photo !== null) {
      // The value stays, but show the photo it should be compared with.
      infos[id] = { ...best.info, handling: old.handling };
      if (differs(best.value)) infos[id].note = 'The photos show something different';
    }
  };
  for (const id of GOAL_IDS) {
    const views = photos.flatMap((photo) => {
      const r = card.readings[photo].goals[id];
      return r ? [{ photo, value: r.halves, confidence: r.confidence, note: r.note, crop: r.crop }] : [];
    });
    settle(goals, stacks, id, combine(views, (a, b) => a.join() === b.join(), sameCount), (value) => !sameCount(value, stackOf(card.state, id)));
  }
  for (const q of QUADRANTS) {
    const views = photos.flatMap((photo) => {
      const r = card.readings[photo].toggles[q];
      return r ? [{ photo, value: r.color, confidence: r.confidence, note: r.note, crop: r.crop }] : [];
    });
    const same = (a, b) => a === b;
    settle(toggles, colors, q, combine(views, same, same), () => false);
  }
  return { ...card, goals, toggles, state: { ...card.state, stacks, toggles: colors } };
}

/**
 * The clearest view wins, whatever order the photos came in. The analyzer leaves a note on anything
 * it wasn't sure of, so no note means a confident reading. Confident views that would score
 * differently get a note, because one of them has to be wrong.
 */
function combine(views, isSame, scoresTheSame) {
  if (!views.length) return null;
  const best = views.reduce((a, b) => (b.confidence > a.confidence ? b : a));
  let note = best.note;
  if (best.confidence >= 0.4 && views.some((v) => v.photo !== best.photo && isSame(v.value, best.value))) note = null;
  const sure = views.filter((v) => v.note === null);
  if (sure.some((v) => !scoresTheSame(v.value, sure[0].value))) note = 'Two photos disagree';
  return { value: best.value, info: { note, confidence: best.confidence, photo: best.photo, crop: best.crop, handling: 'untouched' } };
}

// Changes by hand

const mark = (infos, id, handling) => ({ ...infos, [id]: { ...(infos[id] ?? blank), handling } });

export const setStack = (card, halves, id) => ({
  ...card,
  state: { ...card.state, stacks: { ...card.state.stacks, [id]: halves } },
  goals: mark(card.goals, id, 'edited'),
});

export const setToggle = (card, color, quadrant) => ({
  ...card,
  state: { ...card.state, toggles: { ...card.state.toggles, [quadrant]: color } },
  toggles: mark(card.toggles, quadrant, 'edited'),
});

export const canAdd = (card, half, id) => canAddColor(card.state, half) && adding(half, stackOf(card.state, id)) !== null;

/** The + button puts a pin half on top of the chosen goal's stack. */
export function addPin(card, half, id) {
  return canAdd(card, half, id) ? countOn(card, adding(half, stackOf(card.state, id)), id) : card;
}

/** The − button takes one off the chosen goal, or off its neighbor if the chosen one has none. */
export function removePin(card, half, id) {
  for (const candidate of [id, ...goalsIn(GOALS[id].zone).filter((g) => g !== id)]) {
    const next = removing(half, stackOf(card.state, candidate));
    if (next) return countOn(card, next, candidate);
  }
  return card;
}

/**
 * Only the goal that changed has been checked, but photos leave the whole zone alone from then on.
 * Otherwise pins counted on one goal could be counted again when a photo fills in the other.
 */
function countOn(card, halves, id) {
  let next = setStack(card, halves, id);
  for (const other of goalsIn(GOALS[id].zone)) {
    if ((next.goals[other] ?? blank).handling === 'untouched') next = { ...next, goals: mark(next.goals, other, 'held') };
  }
  return next;
}

/** "Looks right": accepts everything read in a zone. */
export function approveZone(card, zone) {
  let next = card;
  for (const id of goalsIn(zone)) if (!isChecked(next.goals[id])) next = { ...next, goals: mark(next.goals, id, 'approved') };
  return isQuadrant(zone) ? approveToggle(next, zone) : next;
}

/** Someone checked that the toggle is the color shown, fully seated and not touching a robot. */
export const approveToggle = (card, quadrant) =>
  isChecked(card.toggles[quadrant]) ? card : { ...card, toggles: mark(card.toggles, quadrant, 'approved') };

export const setRobots = (card, count, alliance) => ({
  ...card,
  robotsEntered: true,
  state: { ...card.state, robots: { ...card.state.robots, [alliance]: Math.min(Math.max(count, 0), 2) } },
});

// What still needs a person

/**
 * A toggle that touches a robot or isn't fully seated counts as yellow (SC4). A photo shows the
 * color but not that, so a red or blue one always needs a yes from a person.
 */
export function needsSeatCheck(card, quadrant) {
  const info = card.toggles[quadrant];
  return !!info && info.photo !== null && !isChecked(info) && toggleOf(card.state, quadrant) !== 'yellow';
}

export const goalsToCheck = (card) => GOAL_IDS.filter((id) => infoNeedsLook(card.goals[id]));
export const togglesToCheck = (card) => QUADRANTS.filter((q) => infoNeedsLook(card.toggles[q]) || needsSeatCheck(card, q));
export const zoneNeedsLook = (card, zone) =>
  goalsToCheck(card).some((id) => GOALS[id].zone === zone) || togglesToCheck(card).includes(zone);

/** What still has to be answered before the score can be trusted, in plain words. */
export function openItems(card) {
  const items = [], goals = goalsToCheck(card).length, toggles = togglesToCheck(card).length;
  if (goals) items.push(goals === 1 ? '1 goal to check' : `${goals} goals to check`);
  if (toggles) items.push(toggles === 1 ? '1 toggle to check' : `${toggles} toggles to check`);
  if (!card.robotsEntered) items.push('midfield robots not entered');
  if (card.state.autonomous === 'notSet') items.push('autonomous bonus not set');
  return items;
}
