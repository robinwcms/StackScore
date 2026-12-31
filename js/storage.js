// Keeps the current match in this browser. Nothing is sent anywhere.
//
// Every GitHub Pages site of one account shares the same storage, so all names start with "stackscore".
import { GOAL_IDS, QUADRANTS } from './core/field.js';

const MATCH = 'stackscore.match', CORNERS = 'stackscore.corners', VERSION = 1;

/** The score sheet is small, so it goes in localStorage, which is written at once. False if that fails. */
export function saveMatch(match) {
  try {
    localStorage.setItem(MATCH, JSON.stringify({ version: VERSION, ...match }));
    return true;
  } catch {
    return false;
  }
}

/** Null when nothing was saved, or when it can't be used any more. */
export function loadMatch() {
  try {
    const saved = JSON.parse(localStorage.getItem(MATCH));
    const { card } = saved ?? {};
    const complete = saved?.version === VERSION && card?.state?.stacks && card.state.toggles && card.state.robots &&
      card.state.winPoint && card.goals && card.toggles && card.readings;
    if (!complete) return null;
    // Matches saved by older versions have no live map.
    const map = saved.liveMap, usable = map && GOAL_IDS.every((id) => map.goals?.[id]) && QUADRANTS.every((q) => map.rollers?.[q]);
    return { ...saved, liveMap: usable ? map : null, practice: !!saved.practice };
  } catch {
    return null;
  }
}

/** Remembers the last corner positions. With the phone on a stand, every match lines up already. */
export function saveCorners(corners, aspect) {
  try { localStorage.setItem(CORNERS, JSON.stringify({ aspect, corners })); } catch { /* only a convenience */ }
}

export function loadCorners(aspect) {
  try {
    const saved = JSON.parse(localStorage.getItem(CORNERS));
    const usable = Math.abs(saved.aspect - aspect) < 0.01 && saved.corners.length === 4 &&
      saved.corners.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    return usable ? saved.corners : null;
  } catch {
    return null;
  }
}

// Photos are too big for localStorage, so they go in IndexedDB.

let opened = null;
function database() {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('stackscore', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opened;
}

async function inPhotos(mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('photos', mode), request = action(transaction.objectStore('photos'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

// Without a saved photo only its pictures are missing after a reload, never the score, so these don't complain.
export const savePhoto = (index, photo) => inPhotos('readwrite', (store) => store.put(photo, index)).catch(() => {});
export const getPhoto = (index) => inPhotos('readonly', (store) => store.get(index)).catch(() => undefined);
export const removePhotos = () => inPhotos('readwrite', (store) => store.clear()).catch(() => {});
