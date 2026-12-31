// The score sheet: score, autonomous, then one tab for each part of the field.
import { useState } from '../vendor/preact-htm.js';
import { GOALS, QUADRANTS, ZONES, goalsIn, goalsLeftToRight, isQuadrant, zoneName } from '../core/field.js';
import { HALVES, countZone, score, stackOf, stackProblem, TALLEST, toggleOf, yellowOwner } from '../core/scoring.js';
import { addPin, approveToggle, approveZone, canAdd, infoNeedsLook, needsSeatCheck, openItems, removePin, setRobots, setStack, setToggle, zoneNeedsLook } from '../core/card.js';
import { model } from '../model.js';
import { BigButton, CheckNote, Confirm, Dialog, Icon, PhotoButtons, Picture, PieceMark, cropFor, cx, halfLetter, halfName, html } from './common.js';
import { FieldMap, StackGlyph, ZoneScene } from './field.js';

const zoneSide = (zone) => (zone.startsWith('red') ? 'red' : zone.startsWith('blue') ? 'blue' : 'middle');

export function Score() {
  const [confirms, setConfirms] = useState(false);
  const { tab, card } = model, open = (next) => { model.set({ tab: next }); scrollTo(0, 0); };
  return html`
    <main class="screen">
      <header class="bar">
        <button type="button" class="link" onClick=${() => model.go('home')}><${Icon} name="back" />Home</button>
        <h1 tabindex="-1">Score</h1>
        <button type="button" class="link" onClick=${() => setConfirms(true)}>New match</button>
      </header>
      <div class="sheet-top">
        <${ScoreHeader} />
        <${AutonomousStrip} />
        <nav class="tabs" aria-label="Parts of the field">
          ${['overview', ...ZONES].map((item) => {
            const marked = item !== 'overview' && zoneNeedsLook(card, item);
            return html`<button type="button" class=${cx(zoneSide(item), item === tab && 'chosen')} aria-current=${item === tab ? 'true' : null} data-tab=${item} onClick=${() => open(item)}>
              ${item === 'overview' ? 'Overview' : zoneName[item]}${marked && html`<i class="dot"></i><span class="hidden-text">, needs a check</span>`}</button>`;
          })}
        </nav>
      </div>
      <${SaveWarning} />
      ${tab === 'overview' ? html`<${Overview} open=${open} />` : html`<${Zone} key=${tab} zone=${tab} />`}
      ${confirms && html`<${Confirm} title="Start a new match?" text="This score and its photos will be deleted." action="New match"
        onConfirm=${() => model.newMatch()} onClose=${() => setConfirms(false)} />`}
    </main>`;
}

export const SaveWarning = () => model.cantSave && html`
  <p class="card notice"><${Icon} name="warning" /><span>This browser isn't saving the match. Keep this page open until you're done.</span></p>`;

/** The running score. The eye hides it, so people check the counts instead of the result. */
function ScoreHeader() {
  const { card, hidesScore } = model;
  return html`
    <${ScoreBoard} state=${card.state} hides=${hidesScore}>
      <button type="button" aria-label=${hidesScore ? 'Show the score' : 'Hide the score'} onClick=${() => model.set({ hidesScore: !hidesScore })}><${Icon} name=${hidesScore ? 'eyeOff' : 'eye'} /></button>
    <//>`;
}

export function ScoreBoard({ state, hides = false, children }) {
  const red = score(state, 'red').total, blue = score(state, 'blue').total;
  return html`
    <div class=${cx('score', hides && 'hides')}>
      <b class="red" aria-hidden="true" data-score="red">${red}</b><b class="blue" aria-hidden="true" data-score="blue">${blue}</b>
      <span class="hidden-text" role="status">${hides ? 'Score hidden' : `Red ${red}, blue ${blue}`}</span>
      ${children}
    </div>`;
}

/** Autonomous results, always one tap away under the score. */
function AutonomousStrip() {
  const { state } = model.card;
  const chip = (title, color, chosen, label, onClick) => html`
    <button type="button" class=${cx('chip', color, chosen && 'chosen')} aria-pressed=${String(chosen)} aria-label=${label} onClick=${onClick}>${title}</button>`;
  const bonus = (value, title, color) => chip(title, color, state.autonomous === value, `Autonomous bonus, ${title}`,
    () => model.editState({ autonomous: state.autonomous === value ? 'notSet' : value }));
  const winPoint = (side) => chip(halfName[side], side, state.winPoint[side], `${halfName[side]} autonomous win point`,
    () => model.editState({ winPoint: { ...state.winPoint, [side]: !state.winPoint[side] } }));
  return html`
    <div class="autonomous">
      <div><small>Autonomous bonus</small><div class="chips">${bonus('red', 'Red', 'red')}${bonus('tie', 'Tie', 'gray')}${bonus('blue', 'Blue', 'blue')}${bonus('noBonus', 'None', 'gray')}</div></div>
      <div class="win-point"><small>Win point</small><div class="chips">${winPoint('red')}${winPoint('blue')}</div></div>
    </div>`;
}

// Overview: the whole field at a glance. Nothing is entered here; choose a part of the field to open its tab.

function Overview({ open }) {
  const { card } = model, items = openItems(card), first = card.photoCount === 0;
  return html`
    <div class="split">
      <div class="column">
        ${model.unsureOfSides && html`<${SidesWarning} />`}
        ${items.length > 0 && html`<p class="card notice"><${Icon} name="warning" /><span>Not final yet: ${items.join(', ')}.</span></p>`}
        <div>
          <${FieldMap} card=${card} open=${open} />
          <p class="muted small centered">Tap a part of the field to count it. Its color shows who owns the yellow pins there.</p>
        </div>
      </div>
      <div class="column">
        <div class="summaries">${QUADRANTS.map((q) => html`<button type="button" class="card" onClick=${() => open(q)}><${ZoneTitle} zone=${q} /><${Counts} zone=${q} /></button>`)}</div>
        <button type="button" class="card" onClick=${() => open('center')}>
          <${ZoneTitle} zone="center" />
          <div class="pair">
            <div><small class="muted">Center goal</small><${Counts} zone="center" /></div>
            <div><small class="muted">Robots</small>${['red', 'blue'].map((side) => html`<${CountLine} half=${side} value=${card.state.robots[side]} />`)}</div>
          </div>
        </button>
        <${Breakdown} />
        <section class="card">
          <h2>${first ? 'Fill this in from a photo' : 'Something hidden?'}</h2>
          <p class="muted">${first
            ? "The app counts the pins and toggles for you. Quadrants you've already counted by hand stay as they are."
            : 'Add a photo from another side. The clearer view of each goal is used, and your own changes stay.'}</p>
          <${PhotoButtons} addsAngle />
          ${model.canTurnField && !model.unsureOfSides && html`<button type="button" class="link" disabled=${!!model.working} onClick=${() => model.turnField()}><${Icon} name="turn" />Turn the field a quarter turn</button>`}
        </section>
      </div>
    </div>`;
}

const SidesWarning = () => html`
  <section class="card">
    <h2>Which side is red?</h2>
    <p class="muted">The red and blue goals were hard to see. If these counts don't match the field, turn it until they do.</p>
    <div class="stack-gap">
      <${BigButton} icon="turn" disabled=${!!model.working || !model.canTurnField} onClick=${() => model.turnField()}>Turn the field<//>
      <${BigButton} filled onClick=${() => model.set({ unsureOfSides: false })}>This is right<//>
    </div>
  </section>`;

const ZoneTitle = ({ zone }) => html`
  <strong class=${cx('zone-title', zoneSide(zone))}>${zoneName[zone]}${zoneNeedsLook(model.card, zone) && html`<${Icon} name="eye" label="Needs a check" />`}</strong>`;
const CountLine = ({ half, value }) => html`<span class="count-line"><${PieceMark} half=${half} />${halfName[half]} <b>${value}</b></span>`;
const Counts = ({ zone }) => {
  const count = countZone(model.card.state, zone);
  return ['red', 'blue', 'yellow'].map((half) => html`<${CountLine} half=${half} value=${count[half]} />`);
};

/** Where each side's points came from. */
function Breakdown() {
  const red = score(model.card.state, 'red'), blue = score(model.card.state, 'blue');
  const rows = [['Alliance pins', 'alliancePins'], ['Yellow pins', 'yellowPins'], ['Midfield robots', 'midfield'], ['Autonomous', 'autonomous']];
  return html`
    <table class="card breakdown">
      <thead class="hidden-text"><tr><th>Points from</th><th>Red</th><th>Blue</th></tr></thead>
      <tbody>${rows.map(([label, key]) => html`<tr><th scope="row">${label}</th><td class="red">${red[key]}</td><td class="blue">${blue[key]}</td></tr>`)}</tbody>
    </table>`;
}

// One quadrant, or the Midfield

function Zone({ zone }) {
  const { card } = model, { state } = card, quadrant = isQuadrant(zone);
  const [selected, setSelected] = useState(goalsIn(zone)[0]);   // the goal that gets the next pin
  const [editing, setEditing] = useState(null);
  const count = countZone(state, zone), notes = notesFor(zone);
  const hasPhoto = goalsIn(zone).some((id) => (card.goals[id]?.photo ?? null) !== null);
  return html`
    <div class="split">
      <div class="column">
        <${ZoneScene} zone=${zone} state=${state} selected=${selected} select=${setSelected} />
        ${notes.length > 0 && html`
          <section class="card check">
            ${notes.map((note) => html`<${CheckNote}>${note}<//>`)}
            <p class="muted">${hasPhoto && Object.keys(model.photos).length ? 'Compare the counts with the photos on this page, then fix them or confirm.' : 'Compare the counts with the field, then fix them or confirm.'}</p>
            <${BigButton} filled onClick=${() => model.edit(approveZone, zone)}>Looks right<//>
          </section>`}
        ${['red', 'blue', 'yellow'].map((half) => html`
          <${Counter} key=${half} name=${`${halfName[half]} pins`} half=${half} value=${count[half]} canAdd=${canAdd(card, half, selected)}
            change=${(by) => model.edit(by > 0 ? addPin : removePin, half, selected)} />`)}
        ${quadrant ? html`<${ToggleRow} quadrant=${zone} />` : html`<${Robots} />`}
        <p class="muted small">${helpFor(zone)}</p>
      </div>
      ${hasPhoto && html`<div class="column"><${Evidence} zone=${zone} edit=${setEditing} /></div>`}
    </div>
    ${editing && html`<${StackEditor} goal=${editing} start=${stackOf(state, editing)} crop=${cropFor(card.goals[editing])}
      save=${(halves) => model.edit(setStack, halves, editing)} onClose=${() => setEditing(null)} />`}`;
}

/** What was hard to read. A toggle that only needs its seating checked asks in its own row instead. */
function notesFor(zone) {
  const { card } = model, say = (note) => note[0].toLowerCase() + note.slice(1);
  const notes = goalsIn(zone).filter((id) => infoNeedsLook(card.goals[id])).map((id) => `${GOALS[id].name}: ${say(card.goals[id].note)}.`);
  if (!isQuadrant(zone)) return notes;
  if (infoNeedsLook(card.toggles[zone])) notes.push(`Toggle: ${say(card.toggles[zone].note)}.`);
  // "Looks right" answers this too, so it has to be asked here as well.
  if (notes.length && needsSeatCheck(card, zone)) notes.push("Toggle: make sure it's fully seated and not touching a robot.");
  return notes;
}

function helpFor(zone) {
  const owner = yellowOwner(model.card.state, zone), count = 'Count every pin half you can see. A half inside the gray side of a cup doesn\'t count. ';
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

function Robots() {
  const { card } = model;
  return html`
    ${['red', 'blue'].map((side) => html`<${Counter} key=${side} name=${`${halfName[side]} robots`} half=${side} value=${card.state.robots[side]} canAdd=${card.state.robots[side] < 2}
      change=${(by) => model.edit(setRobots, card.state.robots[side] + by, side)} />`)}
    ${!card.robotsEntered && html`<${BigButton} onClick=${() => model.edit(setRobots, 0, 'red')}>No robots in the Midfield<//>`}`;
}

export const ToggleChoices = ({ color, choose, children }) => html`
  <div class="toggle-choices" role="group" aria-label="Toggle">
    <strong>Toggle${children}</strong>
    ${['red', 'yellow', 'blue'].map((choice) => html`
      <button type="button" class=${cx(choice === color && 'chosen')} aria-pressed=${String(choice === color)} aria-label=${`${halfName[choice]} toggle`} onClick=${() => choose(choice)}>
        <${PieceMark} half=${choice} big filled=${choice === color} />${halfName[choice]}</button>`)}
  </div>`;

function ToggleRow({ quadrant }) {
  const { card } = model, color = toggleOf(card.state, quadrant), asks = needsSeatCheck(card, quadrant);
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

/** Each goal's photo next to what was read from it. Live scoring keeps no photos, so then it's only the stacks. */
function Evidence({ zone, edit }) {
  const { card } = model, toggle = isQuadrant(zone) && cropFor(card.toggles[zone]);
  return html`
    <section class="card evidence">
      <h2>${goalsIn(zone).some((id) => card.goals[id]?.crop) ? 'From the photo' : 'Stacks'}</h2>
      ${toggle && html`<div class="toggle-photo"><${Picture} ...${toggle} label="Photo of this toggle" /></div>`}
      <div class="goal-columns">
        ${goalsLeftToRight(zone).map((id) => {
          const crop = cropFor(card.goals[id]);
          return html`
            <button type="button" key=${id} data-edit=${id} onClick=${() => edit(id)}>
              <span class="goal-pictures">${crop && html`<${Picture} ...${crop} />`}<${StackGlyph} halves=${stackOf(card.state, id)} kind=${GOALS[id].kind} /></span>
              <strong>${GOALS[id].name}</strong>
              <small class="muted"><${Icon} name="pencil" />Edit stack</small>
            </button>`;
        })}
      </div>
    </section>`;
}

/** Fixes one goal's stack, with the photo alongside if there is one. */
export function StackEditor({ goal, start, crop, save, onClose }) {
  const [halves, setHalves] = useState(start);
  const { zone, name } = GOALS[goal], problem = stackProblem(halves), source = crop ? 'photo' : 'field';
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
      <p class="muted">Match each level to the ${source}. Use Hid (hidden) for a half inside the gray side of a cup.</p>
      ${problem && html`<${CheckNote}>${problem} Check the ${source} again.<//>`}
      <div class="editor">
        ${crop && html`<div class="editor-photo"><${Picture} ...${crop} label="Photo of this goal" /></div>`}
        <div class="stack-gap levels">
          <${BigButton} icon="plus" disabled=${halves.length >= TALLEST} onClick=${() => setHalves([...halves, next])}>Add on top<//>
          ${halves.map((_, i) => level(halves.length - 1 - i))}
          <${BigButton} icon="minus" disabled=${!halves.length} onClick=${() => setHalves(halves.slice(0, -1))}>Remove top<//>
        </div>
      </div>
    <//>`;
}
