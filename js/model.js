// The app's state: the current match, its photos and which screen is open.
import { applyPhoto, forgetPhoto, newCard } from './core/card.js';
import { loadPhoto, pixelsAreHidden, readPhoto } from './photos.js';
import { getPhoto, loadMatch, removePhotos, saveCorners, saveMatch, savePhoto } from './storage.js';

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

class Model {
  card = newCard();
  matchId = newId();
  /** Entered on the home screen, before there is a photo. Moves into the next match that starts. */
  nextAutonomous = 'notSet';
  /** The latest photo with its corners and turn, so it can be turned again. */
  lastRead = null;
  /** Stays true until someone says the field is the right way round. */
  unsureOfSides = false;

  screen = 'home';     // 'home' | 'corners' | 'score'
  tab = 'overview';    // or a zone
  hidesScore = false;
  photos = {};         // photo number -> opened photo
  pending = null;      // { photo, bytes, type, addsAngle } while its corners are being marked
  working = null;      // what to say while something takes a moment
  error = null;
  cantSave = false;

  listener = () => {};

  /** Every change goes through here, so it is always saved and always shown. */
  set(changes) {
    Object.assign(this, changes);
    const { card, matchId, nextAutonomous, lastRead, unsureOfSides } = this;
    this.cantSave = !saveMatch({ card, matchId, nextAutonomous, lastRead, unsureOfSides, wasScoring: this.screen === 'score' });
    this.listener();
  }

  // Screens

  start() {
    const saved = loadMatch();
    if (saved) {
      const { card, matchId, nextAutonomous, lastRead, unsureOfSides } = saved;
      Object.assign(this, { card, matchId, nextAutonomous, lastRead, unsureOfSides });
      if (saved.wasScoring && this.hasMatch && !location.hash) history.pushState(null, '', '#score');
      this.restorePhotos();
    }
    addEventListener('popstate', () => this.followAddress());
    this.followAddress();
  }

  followAddress() {
    const name = location.hash.slice(1);
    if (name === 'score') this.set({ screen: 'score' });
    else if (name === 'corners' && this.pending) this.set({ screen: 'corners' });
    else {
      if (name) history.replaceState(null, '', location.pathname + location.search);
      this.set({ screen: 'home' });
    }
  }

  go(screen, { replace = false } = {}) {
    const address = screen === 'home' ? location.pathname + location.search : `#${screen}`;
    history[replace ? 'replaceState' : 'pushState'](null, '', address);
    this.set({ screen });
  }

  // Matches

  get hasMatch() { return JSON.stringify(this.card) !== JSON.stringify(newCard()); }

  beginMatch() {
    removePhotos();
    const card = newCard();
    card.state.autonomous = this.nextAutonomous;
    this.set({ card, matchId: newId(), nextAutonomous: 'notSet', lastRead: null, unsureOfSides: false, photos: {}, tab: 'overview' });
  }

  startByHand() {
    this.beginMatch();
    this.go('score');
  }

  newMatch() {
    this.nextAutonomous = 'notSet';
    this.pending = null;
    this.beginMatch();
    this.go('home');
  }

  /** Applies one of the functions in card.js, for example edit(addPin, 'red', 'center'). */
  edit(change, ...details) { this.set({ card: change(this.card, ...details) }); }

  editState(changes) { this.set({ card: { ...this.card, state: { ...this.card.state, ...changes } } }); }

  // Photos

  async open(file, addsAngle) {
    this.set({ working: 'Opening photo' });
    try {
      const bytes = await file.arrayBuffer(), { type } = file;
      const photo = await loadPhoto(bytes, type);
      this.set({ working: null, pending: { photo, bytes, type, addsAngle } });
      this.go('corners');
    } catch {
      this.set({ working: null, error: "The photo couldn't be opened. Try another one, or save it as a JPEG first." });
    }
  }

  /** corners are fractions of the photo. */
  async read(corners) {
    const { pending } = this;
    if (!pending || this.working) return;
    if (pixelsAreHidden()) {
      this.set({ error: "This browser's privacy settings hide photo colors from websites. Allow canvas access for this site, or use another browser." });
      return;
    }
    const { photo } = pending, points = corners.map((p) => ({ x: p.x * photo.width, y: p.y * photo.height }));
    const analysis = await this.analyze(photo, points, null);
    // Someone went back while it was being read.
    if (this.pending !== pending || this.screen !== 'corners' || analysis === undefined) return;
    if (!analysis) {
      this.set({ error: "Those corners don't line up with a field. Put each handle on an outside top corner of the field wall." });
      return;
    }
    saveCorners(corners, photo.width / photo.height);
    // Only now replace the last match, so backing out of a new photo loses nothing.
    if (!pending.addsAngle) this.beginMatch();
    const index = this.card.photoCount;
    savePhoto(index, { match: this.matchId, bytes: pending.bytes, type: pending.type });
    this.set({
      pending: null,
      photos: { ...this.photos, [index]: photo },
      card: applyPhoto(this.card, analysis, index),
      lastRead: { photo: index, corners: points, orientation: analysis.orientation },
      unsureOfSides: analysis.orientationConfidence < 0.25,
    });
    this.go('score', { replace: true });
  }

  /** Reads the latest photo again with the field turned a quarter turn. */
  async turnField() {
    const last = this.lastRead;
    if (!this.canTurnField || this.working) return;
    const orientation = (last.orientation + 1) % 4;
    const analysis = await this.analyze(this.photos[last.photo], last.corners, orientation);
    if (!analysis || this.lastRead !== last) return;
    this.set({ card: applyPhoto(forgetPhoto(this.card, last.photo), analysis, last.photo), lastRead: { ...last, orientation } });
  }

  get canTurnField() { return !!this.lastRead && !!this.photos[this.lastRead.photo]; }

  /** Undefined when something went wrong, which has already been said. */
  async analyze(photo, corners, turn) {
    this.set({ working: 'Reading the field' });
    try {
      const analysis = await readPhoto(photo, corners, turn);
      this.set({ working: null });
      return analysis;
    } catch {
      this.set({ working: null, error: "The photo couldn't be read. Reload the page and try again. Your score sheet is saved." });
      return undefined;
    }
  }

  /** The photos take longer to open than the score, so they follow in the background. */
  async restorePhotos() {
    const match = this.matchId;
    for (const index of Object.keys(this.card.readings)) {
      const saved = await getPhoto(Number(index));
      if (saved?.match !== match) continue;
      const photo = await loadPhoto(saved.bytes, saved.type).catch(() => null);
      if (this.matchId !== match) return;
      if (photo) this.set({ photos: { ...this.photos, [index]: photo } });
    }
  }
}

export const model = new Model();
