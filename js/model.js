// The app's state: the current match and which screen is open.
import { newMatch, seenCount } from './core/match.js';
import { loadMatch, saveMatch } from './storage.js';

const SCREENS = ['start', 'live', 'score'];
/** After a reload it goes on where it was. The next day it starts on the first screen, with the match still there. */
const GOES_ON = 30 * 60 * 1000; // ms

class Model {
  match = newMatch();
  /** In practice and skills runs, black goals may start without a yellow pin. */
  practice = false;

  screen = 'start';    // one of SCREENS
  tab = 'overview';    // or a zone, on the score sheet
  hidesScore = false;
  cantSave = false;

  listener = () => {};

  /** Every change goes through here, so it is always saved and always shown. */
  set(changes) {
    Object.assign(this, changes);
    this.save();
    this.listener();
  }

  save() {
    clearTimeout(this.savingSoon);
    this.savingSoon = null;
    const { match, practice, screen } = this;
    this.cantSave = !saveMatch({ match, practice, screen, at: Date.now() });
  }

  /** The camera changes the match several times a second. That is shown at once, but saved once a second at most. */
  showLook({ goals, toggles, robots, robotsNext, tracked }) {
    this.match = { ...this.match, goals, toggles, robots, robotsNext, tracked };
    this.listener();
    this.savingSoon ??= setTimeout(() => this.save(), 1000);
  }

  // Screens

  start() {
    const saved = loadMatch();
    if (saved) {
      Object.assign(this, { match: saved.match, practice: saved.practice });
      const goesOn = this.hasMatch && Date.now() - saved.at < GOES_ON && ['live', 'score'].includes(saved.screen);
      if (goesOn && !location.hash) history.pushState(null, '', `#${saved.screen}`);
    }
    addEventListener('popstate', () => this.followAddress());
    this.followAddress();
  }

  followAddress() {
    const name = location.hash.slice(1);
    if (name && !SCREENS.includes(name)) history.replaceState(null, '', location.pathname + location.search);
    this.set({ screen: SCREENS.includes(name) ? name : 'start' });
  }

  go(screen) {
    history.pushState(null, '', screen === 'start' ? location.pathname + location.search : `#${screen}`);
    this.set({ screen });
  }

  // Matches

  get hasMatch() { return JSON.stringify(this.match) !== JSON.stringify(newMatch()); }
  get seen() { return seenCount(this.match); }

  newMatch() { this.set({ match: newMatch(), tab: 'overview' }); }

  /** Applies one of the functions in match.js, for example edit(addPin, 'red', 'center'). */
  edit(change, ...details) { this.set({ match: change(this.match, ...details) }); }
}

export const model = new Model();
