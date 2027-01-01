// The first screen: one button that turns the camera on.
import { useState } from '../vendor/preact-htm.js';
import { forMatch, stateOf } from '../core/match.js';
import { model } from '../model.js';
import { BigButton, Confirm, Icon, html } from './common.js';
import { StackGlyph } from './field.js';
import { ScoreBoard } from './score.js';

const TIPS = [
  'Stand on any side of the field and show at least three goals at once. Hold the phone any way you like, with the tops of the stacks in the picture.',
  'Move around until all nine goals and four toggles have been seen.',
  'When something changes, point the phone at it again. The score follows.',
  'When time is up, show it the Midfield. It counts the parked robots, or you tap the numbers yourself. Press Finish before anyone picks up a robot.',
];

export function Start() {
  const [confirms, setConfirms] = useState(false), { hasMatch, practice, match, seen } = model;
  const setPractice = (on) => model.set({ practice: on, match: on ? match : forMatch(match) });
  return html`
    <main class="screen narrow">
      <header class="hero">
        <${StackGlyph} halves=${['hidden', 'yellow', 'red', 'hidden', 'blue']} kind="neutral" unit=${17} decorative />
        <div>
          <h1 tabindex="-1">StackScore</h1>
          <p class="muted">Point your phone at an Override field and watch the score.</p>
        </div>
      </header>

      ${hasMatch && html`<section class="card"><${ScoreBoard} state=${stateOf(match)} /><p class="muted">This match is still open${seen ? `, with ${seen} of 13 goals and toggles counted` : ''}.</p></section>`}
      <div class="stack-gap">
        <${BigButton} filled icon="camera" onClick=${() => model.go('live')}>${hasMatch ? 'Continue' : 'Start'}<//>
        ${hasMatch && html`<${BigButton} icon="plus" onClick=${() => setConfirms(true)}>New match<//>`}
        <label class="card switch"><span>Practice or skills run<small class="muted">Black goals may start without a yellow pin</small></span>
          <input type="checkbox" checked=${practice} onChange=${(e) => setPractice(e.target.checked)} /></label>
        <button type="button" class="link" onClick=${() => model.go('score')}>${hasMatch ? 'Open the score sheet' : 'Score by hand instead'}</button>
      </div>

      <section class="card">
        <h2>How it works</h2>
        <ul class="tips">${TIPS.map((tip) => html`<li><${Icon} name="check" /><span>${tip}</span></li>`)}</ul>
        <p class="muted small">It can't see past a robot, so walk to the other side or fix that goal by hand.</p>
      </section>
      <section class="card">
        <h2>No field around?</h2>
        <p class="muted">Play a match video on a computer and point your phone at the screen. Hold it sideways and straight in front of the screen, so the field fills the picture.</p>
      </section>

      <footer class="muted small">
        <p>The camera picture stays on this device. Nothing is saved but the score, and nothing is uploaded.</p>
        <p>Unofficial, and not made or endorsed by VEX Robotics or the RECF. Uses the scoring rules in Game Manual v2.2. The Head Referee's score is the one that counts.</p>
      </footer>
      ${confirms && html`<${Confirm} title="Start a new match?" text="This score will be deleted." action="New match"
        onConfirm=${() => { model.newMatch(); model.go('live'); }} onClose=${() => setConfirms(false)} />`}
    </main>`;
}
