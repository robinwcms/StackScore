// Keeps the current match in this browser. Nothing is sent anywhere.
//
// Every GitHub Pages site of one account shares the same storage, so all names start with "stackscore".
import { GOAL_IDS, QUADRANTS } from './core/field.js';
import { newMatch } from './core/match.js';

const MATCH = 'stackscore.live-match', VERSION = 1;

/** Written at once. False if that fails, for example in a private window. */
export function saveMatch(saved) {
  try {
    localStorage.setItem(MATCH, JSON.stringify({ version: VERSION, ...saved }));
    return true;
  } catch {
    return false;
  }
}

/** Null when nothing was saved, or when it can't be used any more. */
export function loadMatch() {
  try {
    const saved = JSON.parse(localStorage.getItem(MATCH)), { match } = saved ?? {};
    const complete = saved?.version === VERSION && match?.robots && match.winPoint && typeof match.autonomous === 'string' &&
      GOAL_IDS.every((id) => match.goals?.[id]) && QUADRANTS.every((q) => match.toggles?.[q]);
    return complete ? { match: upgraded(match), practice: !!saved.practice, screen: saved.screen, at: saved.at ?? 0 } : null;
  } catch {
    return null;
  }
}

/** Matches that an older version saved don't have everything a match has now. The oldest ones only say whether both alliances' robots were entered. */
function upgraded(match) {
  const fresh = newMatch(), { robotsEntered: entered } = match;
  const filled = (spots) => Object.fromEntries(Object.entries(fresh[spots]).map(([id, blank]) => [id, { ...blank, ...match[spots][id] }]));
  return { ...fresh, ...match, goals: filled('goals'), toggles: filled('toggles'), robotsEntered: typeof entered === 'object' ? entered : { red: !!entered, blue: !!entered } };
}

/** Older versions of the app kept photos and corner positions. Nothing uses them any more, so free the space. */
export function removeOldPhotos() {
  try {
    for (const name of ['stackscore.match', 'stackscore.corners']) localStorage.removeItem(name);
    indexedDB.deleteDatabase('stackscore').onerror = (event) => event.preventDefault();
  } catch { /* then they stay, which does no harm */ }
}
