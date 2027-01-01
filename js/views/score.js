// The score sheet: score, autonomous, then one tab for each part of the field.
import { useState } from '../vendor/preact-htm.js';
import { GOALS, QUADRANTS, ZONES, goalsIn, goalsLeftToRight, isQuadrant, zoneName } from '../core/field.js';
import { HALVES, countZone, score, stackOf, stackProblem, TALLEST, toggleOf, yellowOwner } from '../core/scoring.js';
import {
  addPin, approveToggle, approveZone, cameraWasUsed, canAdd, countRobotsAgain, needsSeatCheck, openItems, reasonToLook, removePin, robotsToCheck, setRobots, setStack, setToggle,
  stateOf, zoneNeedsLook,
} from '../core/match.js';
import { model } from '../model.js';
import { BigButton, CheckNote, Confirm, Dialog, Icon, PieceMark, cx, halfLetter, halfName, html } from './common.js';
import { FieldMap, StackGlyph, ZoneScene } from './field.js';

const zoneSide = (zone) => (zone.startsWith('red') ? 'red' : zone.startsWith('blue') ? 'blue' : 'middle');

export function Score() {
  const [confirms, setConfirms] = useState(false);
  const { tab, match } = model, open = (next) => { model.set({ tab: next }); scrollTo(0, 0); };
  return html`
    <main class="screen">
      <header class="bar">
        <button type="button" class="link" onClick=${() => model.go('live')}><${Icon} name="back" />Camera</button>
        <h1 tabindex="-1">Score</h1>
        <button type="button" class="link" onClick=${() => setConfirms(true)}>New match</button>
      </header>
      <div class="sheet-top">
        <${ScoreHeader} />
        <div class="autonomous"><${BonusChips} /><${WinPointChips} /></div>
        <nav class="tabs" aria-label="Parts of the field">
          ${['overview', ...ZONES].map((item) => {
            const marked = item !== 'overview' && zoneNeedsLook(match, item);
            return html`<button type="button" class=${cx(zoneSide(item), item === tab && 'chosen')} aria-current=${item === tab ? 'true' : null} data-tab=${item} onClick=${() => open(item)}>
              ${item === 'overview' ? 'Overview' : zoneName[item]}${marked && html`<i class="dot"></i><span class="hidden-text">, needs a check</span>`}</button>`;
          })}
        </nav>
      </div>
      <${SaveWarning} />
      ${tab === 'overview' ? html`<${Overview} open=${open} />` : html`<${Zone} key=${tab} zone=${tab} />`}
      ${confirms && html`<${Confirm} title="Start a new match?" text="This score will be deleted." action="New match"
        onConfirm=${nextMatch} onClose=${() => setConfirms(false)} />`}
    </main>`;
}

/** Straight on to the next match: the camera comes on again, unless this one was counted by hand. */
function nextMatch() {
  const next = cameraWasUsed(model.match) ? 'live' : 'score';
  model.newMatch();
  if (next !== model.screen) model.go(next);
}

export const SaveWarning = () => model.cantSave && html`
  <p class="card notice"><${Icon} name="warning" /><span>This browser isn't saving the match. Keep this page open until you're done.</span></p>`;

/** The running score. The eye hides it, so people check the counts instead of the result. */
function ScoreHeader() {
  const { match, hidesScore } = model;
  return html`
    <${ScoreBoard} state=${stateOf(match)} hides=${hidesScore}>
      <button type="button" aria-label=${hidesScore ? 'Show the score' : 'Hide the score'} onClick=${() => model.set({ hidesScore: !hidesScore })}><${Icon} name=${hidesScore ? 'eyeOff' : 'eye'} /></button>
    <//>`;
}

export function ScoreBoard({ state, hides = false, children }) {
  const red = score(state, 'red').total, blue = score(state, 'blue').total;
  return html`
    <div class=${cx('score', hides && 'hides')}>
      <b class="red" aria-hidden="true" data-score="red"><i key=${red}>${red}</i></b><b class="blue" aria-hidden="true" data-score="blue"><i key=${blue}>${blue}</i></b>
      <span class="hidden-text" role="status">${hides ? 'Score hidden' : `Red ${red}, blue ${blue}`}</span>
      ${children}
    </div>`;
}

/** seen: the camera filled this in, and nobody has confirmed it. */
const Chip = ({ color, chosen, seen = false, label, onClick, children }) => html`
  <button type="button" class=${cx('chip', color, chosen && 'chosen', seen && 'seen')} aria-pressed=${String(chosen)} aria-label=${label} onClick=${onClick}>${children}</button>`;

/** The autonomous bonus is decided at 0:15, so it's always entered by hand. */
export function BonusChips() {
  const { autonomous } = model.match;
  return html`
    <div><small>Autonomous bonus</small><div class="chips">${[['red', 'Red', 'red'], ['tie', 'Tie', 'gray'], ['blue', 'Blue', 'blue'], ['noBonus', 'None', 'gray']].map(([value, title, color]) => html`
      <${Chip} color=${color} chosen=${autonomous === value} label=${`Autonomous bonus, ${title}`}
        onClick=${() => model.set({ match: { ...model.match, autonomous: autonomous === value ? 'notSet' : value } })}>${title}<//>`)}</div></div>`;
}

/**
 * Robots that end the match in the Midfield. Each one scores, and the side with more of them gets the center goal's yellow pins (SC5, SC6).
 * The camera counts them until someone taps a number. Tapping it again lets the camera count.
 */
export function RobotChips({ change = (...edit) => model.edit(...edit) }) {
  const { match } = model, { robots, robotsEntered, tracked } = match;
  const chip = (side, count) => {
    const now = robots[side] === count, entered = now && robotsEntered[side], seen = now && !entered && tracked.length > 0;
    return html`
      <${Chip} key=${count} color=${side} chosen=${entered} seen=${seen} label=${`${count} ${side}${seen ? ', counted by the camera' : ''}`}
        onClick=${() => (entered ? change(countRobotsAgain, side) : change(setRobots, count, side))}>${seen && html`<${Icon} name="eye" />`}${count}<//>`;
  };
  return html`
    <div class="parked">
      <p><small>Robots parked in the Midfield</small><small class="muted">Center's yellow pins: ${yellowOwner(stateOf(match), 'center') ?? 'nobody'}</small></p>
      <div>${['red', 'blue'].map((side) => html`
        <div class="chips" role="group" aria-label=${`${halfName[side]} robots parked in the Midfield`}>${[0, 1, 2].map((count) => chip(side, count))}</div>`)}</div>
    </div>`;
}

function WinPointChips() {
  const { winPoint } = model.match;
  return html`
    <div class="win-point"><small>Win point</small><div class="chips">${['red', 'blue'].map((side) => html`
      <${Chip} color=${side} chosen=${winPoint[side]} label=${`${halfName[side]} autonomous win point`}
        onClick=${() => model.set({ match: { ...model.match, winPoint: { ...winPoint, [side]: !winPoint[side] } } })}>${halfName[side]}<//>`)}</div></div>`;
}

// Overview: the whole field at a glance. Nothing is entered here; choose a part of the field to open its tab.

function Overview({ open }) {
  const { match } = model, items = openItems(match), used = cameraWasUsed(match);
  return html`
    <div class="split">
      <div class="column">
        ${items.length > 0 && html`<p class="card notice"><${Icon} name="warning" /><span>Not final yet: ${items.join(', ')}.</span></p>`}
        <div>
          <${FieldMap} match=${match} open=${open} />
          <p class="muted small centered">Tap a part of the field to count it. Its color shows who owns the yellow pins there.</p>
        </div>
      </div>
      <div class="column">
        <div class="summaries">${QUADRANTS.map((q) => html`<button type="button" class="card" onClick=${() => open(q)}><${ZoneTitle} zone=${q} /><${Counts} zone=${q} /></button>`)}</div>
        <button type="button" class="card" onClick=${() => open('center')}>
          <${ZoneTitle} zone="center" />
          <div class="pair">
            <div><small class="muted">Center goal</small><${Counts} zone="center" /></div>
            <div><small class="muted">Robots</small>${['red', 'blue'].map((side) => html`<${CountLine} half=${side} value=${match.robots[side]} />`)}</div>
          </div>
        </button>
        <${Breakdown} />
        <section class="card">
          <h2>${used ? 'Something not seen, or different now?' : 'Count it with the camera'}</h2>
          <p class="muted">${used ? 'Point the phone at it again. ' : 'Point the phone at the field and it fills this in. '}What you entered by hand stays.</p>
          <${BigButton} icon="camera" onClick=${() => model.go('live')}>${used ? 'Back to the camera' : 'Open the camera'}<//>
        </section>
      </div>
    </div>`;
}

const ZoneTitle = ({ zone }) => html`
  <strong class=${cx('zone-title', zoneSide(zone))}>${zoneName[zone]}${zoneNeedsLook(model.match, zone) && html`<${Icon} name="eye" label="Needs a check" />`}</strong>`;
const CountLine = ({ half, value }) => html`<span class="count-line"><${PieceMark} half=${half} />${halfName[half]} <b>${value}</b></span>`;
const Counts = ({ zone }) => {
  const count = countZone(stateOf(model.match), zone);
  return ['red', 'blue', 'yellow'].map((half) => html`<${CountLine} half=${half} value=${count[half]} />`);
};

/** Where each side's points came from. */
function Breakdown() {
  const state = stateOf(model.match), red = score(state, 'red'), blue = score(state, 'blue');
  const rows = [['Alliance pins', 'alliancePins'], ['Yellow pins', 'yellowPins'], ['Midfield robots', 'midfield'], ['Autonomous', 'autonomous']];
  return html`
    <table class="card breakdown">
      <thead class="hidden-text"><tr><th>Points from</th><th>Red</th><th>Blue</th></tr></thead>
      <tbody>${rows.map(([label, key]) => html`<tr><th scope="row">${label}</th><td class="red">${red[key]}</td><td class="blue">${blue[key]}</td></tr>`)}</tbody>
    </table>`;
}

// One quadrant, or the Midfield

function Zone({ zone }) {
  const { match } = model, state = stateOf(match), quadrant = isQuadrant(zone);
  const [selected, setSelected] = useState(goalsIn(zone)[0]);   // the goal that gets the next pin
  const [editing, setEditing] = useState(null);
  const count = countZone(state, zone), notes = notesFor(zone);
  const wasSeen = goalsIn(zone).some((id) => match.goals[id].seenAt !== null);
  return html`
    <div class="split">
      <div class="column">
        <${ZoneScene} zone=${zone} state=${state} selected=${selected} select=${setSelected} />
        ${notes.length > 0 && html`
          <section class="card check">
            ${notes.map((note) => html`<${CheckNote}>${note}<//>`)}
            <p class="muted">Compare the counts with the field, then fix them or confirm.</p>
            <${BigButton} filled onClick=${() => model.edit(approveZone, zone)}>Looks right<//>
          </section>`}
        ${['red', 'blue', 'yellow'].map((half) => html`
          <${Counter} key=${half} name=${`${halfName[half]} pins`} half=${half} value=${count[half]} canAdd=${canAdd(match, half, selected)}
            change=${(by) => model.edit(by > 0 ? addPin : removePin, half, selected)} />`)}
        ${quadrant ? html`<${ToggleRow} quadrant=${zone} />` : html`<section class="card"><${RobotChips} /></section>`}
        <p class="muted small">${helpFor(zone)}</p>
      </div>
      ${wasSeen && html`<div class="column"><${Stacks} zone=${zone} edit=${setEditing} /></div>`}
    </div>
    ${editing && html`<${StackEditor} goal=${editing} start=${stackOf(state, editing)}
      save=${(halves) => model.edit(setStack, halves, editing)} onClose=${() => setEditing(null)} />`}`;
}

/** What the camera wasn't sure of. A toggle that only needs its seating checked asks in its own row instead. */
function notesFor(zone) {
  const { match } = model, spots = goalsIn(zone).map((id) => ['goals', id, GOALS[id].name]);
  if (isQuadrant(zone)) spots.push(['toggles', zone, 'Toggle']);
  const notes = spots.flatMap(([kind, id, name]) => {
    const reason = reasonToLook(match, kind, id);
    return reason ? [`${name}: ${reason[0].toLowerCase()}${reason.slice(1)}.`] : [];
  });
  // "Looks right" answers this too, so it has to be asked here as well.
  if (isQuadrant(zone) && notes.length && needsSeatCheck(match, zone)) notes.push("Toggle: make sure it's fully seated and not touching a robot.");
  if (zone === 'center' && robotsToCheck(match)) notes.push(`Robots: the camera counted ${match.robots.red} red and ${match.robots.blue} blue in the Midfield. Any part over the line counts, even an arm.`);
  return notes;
}

function helpFor(zone) {
  const owner = yellowOwner(stateOf(model.match), zone), count = 'Count every pin half you can see. A half inside the gray side of a cup doesn\'t count. ';
  if (zone === 'center') {
    return count + (owner ? `${halfName[owner]} has more robots here, so ${owner} owns the yellow pins.` : 'Robots are even, so the yellow pins score for nobody.');
  }
  return `Tap a goal to choose where + puts the next pin. ${count}` +
    (owner ? `The toggle is ${owner}, so ${owner} owns the yellow pins.` : 'The toggle is yellow, so the yellow pins score for nobody.');
}

/** − 3 +, sized for a thumb. */
const Counter = ({ name, half, value, canAdd: more, change }) => html`
  <div class=${cx('card counter', half)} role="group" aria-label=${name}>
    <span class="counter-name"><${PieceMark} half=${half} />${name}</span>
    <button type="button" aria-label=${`Remove one from ${name}`} disabled=${value <= 0} onClick=${() => change(-1)}><${Icon} name="minus" /></button>
    <output aria-live="polite">${value}</output>
    <button type="button" aria-label=${`Add one to ${name}`} disabled=${!more} onClick=${() => change(1)}><${Icon} name="plus" /></button>
  </div>`;

export const ToggleChoices = ({ color, choose, children }) => html`
  <div class="toggle-choices" role="group" aria-label="Toggle">
    <strong>Toggle${children}</strong>
    ${['red', 'yellow', 'blue'].map((choice) => html`
      <button type="button" class=${cx(choice === color && 'chosen')} aria-pressed=${String(choice === color)} aria-label=${`${halfName[choice]} toggle`} onClick=${() => choose(choice)}>
        <${PieceMark} half=${choice} big filled=${choice === color} />${halfName[choice]}</button>`)}
  </div>`;

function ToggleRow({ quadrant }) {
  const { match } = model, color = toggleOf(stateOf(match), quadrant), asks = needsSeatCheck(match, quadrant);
  return html`
    <section class=${cx('card toggle-row', asks && 'check')}>
      <${ToggleChoices} color=${color} choose=${(choice) => model.edit(setToggle, choice, quadrant)} />
      ${asks && html`
        <div class="stack-gap">
          <${CheckNote}>Fully seated and not touching a robot?<//>
          <${BigButton} filled onClick=${() => model.edit(approveToggle, quadrant)}>Yes, it counts as ${color}<//>
          <${BigButton} onClick=${() => model.edit(setToggle, 'yellow', quadrant)}>No, set it to yellow<//>
        </div>`}
      <p class="muted small">Choose yellow if the toggle is touching a robot or isn't fully seated, whatever color it shows.</p>
    </section>`;
}

/** What the camera read on each goal. */
function Stacks({ zone, edit }) {
  const state = stateOf(model.match);
  return html`
    <section class="card stacks">
      <h2>Stacks</h2>
      <div class="goal-columns">
        ${goalsLeftToRight(zone).map((id) => html`
          <button type="button" key=${id} data-edit=${id} onClick=${() => edit(id)}>
            <span class="goal-picture"><${StackGlyph} halves=${stackOf(state, id)} kind=${GOALS[id].kind} /></span>
            <strong>${GOALS[id].name}</strong>
            <small class="muted"><${Icon} name="pencil" />Edit stack</small>
          </button>`)}
      </div>
    </section>`;
}

/** Fixes one goal's stack, level by level. */
export function StackEditor({ goal, start, save, onClose }) {
  const [halves, setHalves] = useState(start);
  const { zone, name } = GOALS[goal], problem = stackProblem(halves);
  const title = isQuadrant(zone) ? `${zoneName[zone]}, ${name.toLowerCase()}` : name;
  // A sensible starting value for a new level: every cup hides exactly one half.
  const next = halves.length % 2 === 1 && halves.at(-1) !== 'hidden' ? 'hidden' : 'yellow';
  const level = (index) => html`
    <div class="level" role="group" aria-label=${`Level ${index + 1}`} key=${index}>
      ${HALVES.map((option) => html`
        <button type="button" class=${cx(option, halves[index] === option && 'chosen')} aria-pressed=${String(halves[index] === option)} aria-label=${halfName[option]}
          onClick=${() => setHalves(halves.map((h, i) => (i === index ? option : h)))}>${halfLetter[option] || 'Hid'}</button>`)}
    </div>`;
  return html`
    <${Dialog} label=${title} onClose=${onClose} wide>
      <header class="bar">
        <button type="button" class="link" onClick=${onClose}>Cancel</button>
        <h2>${title}</h2>
        <button type="button" class="link" onClick=${() => { save(halves); onClose(); }}><b>Done</b></button>
      </header>
      <p class="muted">Match each level to the field. Use Hid (hidden) for a half inside the gray side of a cup.</p>
      ${problem && html`<${CheckNote}>${problem} Check the field again.<//>`}
      <div class="stack-gap levels">
        <${BigButton} icon="plus" disabled=${halves.length >= TALLEST} onClick=${() => setHalves([...halves, next])}>Add on top<//>
        ${halves.map((_, i) => level(halves.length - 1 - i))}
        <${BigButton} icon="minus" disabled=${!halves.length} onClick=${() => setHalves(halves.slice(0, -1))}>Remove top<//>
      </div>
    <//>`;
}
