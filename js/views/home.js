import { useState } from '../vendor/preact-htm.js';
import { model } from '../model.js';
import { BigButton, Confirm, Icon, PhotoButtons, cx, html, isHandheld } from './common.js';
import { StackGlyph } from './field.js';

const LIVE_TIPS = [
  'Keep at least three goals in the picture. There are no corners to mark.',
  'Walk around the field until every goal has been seen to the top of its stack.',
  'Look again at anything that changes. A new look replaces the old one.',
];
const PHOTO_TIPS = [
  'Get all four corners of the field wall in the picture.',
  "Hold the phone high, at a corner if you can, so robots don't hide stacks.",
  'Take it before anyone moves a robot or a pin.',
];

export function Home() {
  const [confirms, setConfirms] = useState(false), handheld = isHandheld();
  return html`
    <main class="screen narrow">
      <header class="hero">
        <${StackGlyph} halves=${['hidden', 'yellow', 'red', 'hidden', 'blue']} kind="neutral" unit=${17} decorative />
        <div>
          <h1 tabindex="-1">StackScore</h1>
          <p class="muted">Score an Override match live, or from a photo.</p>
        </div>
      </header>

      <div class="stack-gap">
        <${BigButton} filled=${handheld} icon="live" onClick=${() => model.go('live')}
          detail=${handheld ? 'Just point the camera. No photos.' : 'Open this page on your phone for this.'}>${model.hasLive ? 'Continue live scoring' : 'Score live'}<//>
        <${PhotoButtons} filled=${!handheld} />
        <${BigButton} icon="plus" onClick=${() => (model.hasMatch || model.hasLive ? setConfirms(true) : model.startByHand())}>Score by hand<//>
        ${model.hasMatch && html`<button type="button" class="link" onClick=${() => model.go('score')}>Back to the last match</button>`}
      </div>

      <section class="card">
        <h2>For live scoring</h2>
        <${Tips} tips=${LIVE_TIPS} />
        <p class="muted small">It can't see past a robot, so walk to the other side or fix that goal by hand. Check the goals before you trust a close score.</p>
      </section>

      <section class="card">
        <h2>For a good photo</h2>
        <${Tips} tips=${PHOTO_TIPS} />
      </section>

      <${AutonomousPicker} />

      <footer class="muted small">
        <p>Photos and camera pictures stay on this device. Nothing is uploaded.</p>
        <p>Unofficial, and not made or endorsed by VEX Robotics or the RECF. Uses the scoring rules in Game Manual v2.2. The Head Referee's score is the one that counts.</p>
      </footer>
      ${confirms && html`<${Confirm} title="Start a new match?" text="The last match will be deleted." action="New match"
        onConfirm=${() => model.startByHand()} onClose=${() => setConfirms(false)} />`}
    </main>`;
}

const Tips = ({ tips }) => html`<ul class="tips">${tips.map((tip) => html`<li><${Icon} name="check" /><span>${tip}</span></li>`)}</ul>`;

const CHOICES = [
  ['red', 'Red won', '+12 red'], ['blue', 'Blue won', '+12 blue'], ['tie', 'Tied', '+6 each'], ['noBonus', 'No bonus', 'Both broke a rule'],
];

/** The autonomous bonus is decided at 0:15, so it's always entered by hand. */
const AutonomousPicker = () => html`
  <section class="card">
    <h2>Autonomous bonus</h2>
    <p class="muted">Decided at 15 seconds, so the camera can't see it later.</p>
    <div class="choices">
      ${CHOICES.map(([value, title, detail]) => {
        const chosen = model.nextAutonomous === value;
        return html`<button type="button" class=${cx('choice', value, chosen && 'chosen')} aria-pressed=${String(chosen)}
          onClick=${() => model.set({ nextAutonomous: chosen ? 'notSet' : value })}><b>${title}</b><small>${detail}</small></button>`;
      })}
    </div>
  </section>`;
