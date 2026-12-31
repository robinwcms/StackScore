import { useState } from '../vendor/preact-htm.js';
import { model } from '../model.js';
import { BigButton, Confirm, Icon, PhotoButtons, cx, html } from './common.js';
import { StackGlyph } from './field.js';

const TIPS = [
  'Get all four corners of the field wall in the picture.',
  "Hold the phone high, at a corner if you can, so robots don't hide stacks.",
  'Take it before anyone moves a robot or a pin.',
];

export function Home() {
  const [confirms, setConfirms] = useState(false);
  return html`
    <main class="screen narrow">
      <header class="hero">
        <${StackGlyph} halves=${['hidden', 'yellow', 'red', 'hidden', 'blue']} kind="neutral" unit=${17} decorative />
        <div>
          <h1 tabindex="-1">StackScore</h1>
          <p class="muted">Score an Override match from a photo.</p>
        </div>
      </header>

      <div class="stack-gap">
        <${BigButton} icon="live" onClick=${() => model.go('live')}>${model.hasLive ? 'Continue live scoring' : 'Try live scoring'}<//>
        <${PhotoButtons} />
        <${BigButton} icon="plus" onClick=${() => (model.hasMatch || model.hasLive ? setConfirms(true) : model.startByHand())}>Score by hand<//>
        ${model.hasMatch && html`<button type="button" class="link" onClick=${() => model.go('score')}>Back to the last match</button>`}
      </div>

      <section class="card">
        <h2>For a good read</h2>
        <ul class="tips">${TIPS.map((tip) => html`<li><${Icon} name="check" /><span>${tip}</span></li>`)}</ul>
      </section>

      <${AutonomousPicker} />

      <footer class="muted small">
        <p>Photos stay on this device. Nothing is uploaded.</p>
        <p>Unofficial, and not made or endorsed by VEX Robotics or the RECF. Uses the scoring rules in Game Manual v2.2. The Head Referee's score is the one that counts.</p>
      </footer>
      ${confirms && html`<${Confirm} title="Start a new match?" text="The last match will be deleted." action="New match"
        onConfirm=${() => model.startByHand()} onClose=${() => setConfirms(false)} />`}
    </main>`;
}

const CHOICES = [
  ['red', 'Red won', '+12 red'], ['blue', 'Blue won', '+12 blue'], ['tie', 'Tied', '+6 each'], ['noBonus', 'No bonus', 'Both broke a rule'],
];

/** The autonomous bonus is decided at 0:15, so it's always entered by hand. */
const AutonomousPicker = () => html`
  <section class="card">
    <h2>Autonomous bonus</h2>
    <p class="muted">Decided at 15 seconds, so a photo of the finished match can't show it.</p>
    <div class="choices">
      ${CHOICES.map(([value, title, detail]) => {
        const chosen = model.nextAutonomous === value;
        return html`<button type="button" class=${cx('choice', value, chosen && 'chosen')} aria-pressed=${String(chosen)}
          onClick=${() => model.set({ nextAutonomous: chosen ? 'notSet' : value })}><b>${title}</b><small>${detail}</small></button>`;
      })}
    </div>
  </section>`;
