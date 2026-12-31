// The live screen: the camera picture with the score on it. It turns the camera on by itself.
import { useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { GOALS, GOAL_IDS, QUADRANTS, ZONES, goalsLeftToRight, isQuadrant, zoneName } from '../core/field.js';
import { lookAgain, setStack, setToggle, spotStatus, stateOf } from '../core/match.js';
import { pixelsAreHidden, startLive } from '../live.js';
import { model } from '../model.js';
import { BigButton, Dialog, Icon, cx, html } from './common.js';
import { FieldMap, StackGlyph, pins } from './field.js';
import { BonusChips, RobotChips, SaveWarning, ScoreBoard, StackEditor, ToggleChoices } from './score.js';

const PROBLEMS = {
  NotAllowedError: "StackScore isn't allowed to use the camera. Allow it for this site in your browser's settings, then try again.",
  NotFoundError: 'There is no camera on this device.',
  NotReadableError: 'Another app may be using the camera. Close it, then try again.',
  unsupported: "This browser doesn't let websites use the camera. Try Safari or Chrome.",
  colors: "This browser's privacy settings hide camera colors from websites. Allow canvas access for this site, or use another browser.",
  camera: 'The camera was turned off.',
  reader: 'Live scoring stopped working. Reload the page, then start again.',
  other: "The camera couldn't be started.",
};
/** This many looks in a row without the field before saying so, and before saying what may help. One missed look is normal while the phone moves. */
const LOST = 4, LOST_LONG = 40;

const spotIn = (match, id) => match.goals[id] ?? match.toggles[id];
const nameOf = (id) => (!GOALS[id] ? `${zoneName[id]}, toggle` : isQuadrant(GOALS[id].zone) ? `${zoneName[GOALS[id].zone]}, ${GOALS[id].name.toLowerCase()}` : GOALS[id].name);

export function Live() {
  const video = useRef(), attempt = useRef(null);  // set while the camera is starting or on: { live: what startLive() gave back }
  const [on, setOn] = useState(false), [problem, setProblem] = useState(null); // a key of PROBLEMS
  const [missed, setMissed] = useState(LOST);      // looks in a row that didn't find the field
  const [marks, setMarks] = useState(null);        // where to draw on the picture. `steady` when the phone holds still
  const [zone, setZone] = useState(null);          // the part of the field being corrected
  const { match, practice, seen } = model, now = Date.now();

  const stop = () => { attempt.current?.live?.stop(); attempt.current = null; };
  const start = async () => {
    stop();
    const mine = attempt.current = { live: null }, current = () => attempt.current === mine;
    const fail = (why) => { if (current()) { stop(); setOn(false); setMarks(null); setProblem(why); } };
    setProblem(null);
    setMissed(LOST);
    if (pixelsAreHidden()) { fail('colors'); return; }
    const onLook = (look) => {
      if (!current()) return;
      setMissed((n) => (look.marks ? 0 : n + 1));
      setMarks((before) => look.marks && { ...look.marks, steady: isSteady(before, look.marks) });
      model.showLook(look.match);
    };
    try {
      const live = await startLive(video.current, { match: model.match, practice }, onLook, fail);
      if (!current()) { live.stop(); return; }
      mine.live = live;
      setOn(true);
    } catch (error) {
      fail(PROBLEMS[error.message] ? error.message : PROBLEMS[error.name] ? error.name : 'other');
    }
  };

  useEffect(() => {
    // Phones take the camera away while the page is hidden. Go on by itself when it's back.
    const follow = () => {
      if (!document.hidden) { if (!attempt.current) start(); return; }
      if (attempt.current) { stop(); setOn(false); setMarks(null); model.save(); }
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', follow);
    return () => { document.removeEventListener('visibilitychange', follow); stop(); model.save(); };
  }, []);

  /** A change by hand. The worker has its own copy of the match, so it has to hear about it. */
  const change = (...edit) => { model.edit(...edit); attempt.current?.live?.setMatch(model.match); };

  return html`
    <main class="live">
      <div class="stage">
        <video ref=${video} playsinline muted autoplay aria-label="What the camera sees"></video>
        ${on && marks && html`<${Marks} marks=${marks} match=${match} />`}
        <div class="stage-top">
          <h1 class="hidden-text" tabindex="-1">Live score</h1>
          <${ScoreBoard} state=${stateOf(match)} />
          <div class="stage-line">
            <button type="button" class="round" aria-label="Back to the start" onClick=${() => model.go('start')}><${Icon} name="back" /></button>
            ${!problem && html`<p class="live-status" role="status">${statusLine(on, missed, match)}</p>`}
          </div>
        </div>
        ${problem && html`
          <section class="card problem" role="alert">
            <p class="notice"><${Icon} name="warning" /><span>${PROBLEMS[problem]}</span></p>
            <${BigButton} filled icon="camera" onClick=${start}>Try again<//>
          </section>`}
      </div>

      <div class="live-panel">
        <${FieldMap} match=${match} open=${setZone} status=${(id) => spotStatus(spotIn(match, id), now)} />
        <${RobotChips} change=${change} />
        <div class="live-side">
          <p><b>${seen} of 13</b> seen${practice ? ', practice run' : ''}<small class="muted">Tap the field to fix something</small></p>
          <${BonusChips} />
          <${BigButton} filled icon="check" onClick=${() => { model.tab = 'overview'; model.go('score'); }}>Finish<//>
        </div>
        <${SaveWarning} />
      </div>
      ${zone && html`<${ZoneFixer} zone=${zone} change=${change} onClose=${() => setZone(null)} />`}
    </main>`;
}

function statusLine(on, missed, match) {
  if (!on) return 'Starting the camera';
  if (missed >= LOST_LONG) return "Can't find the field. Step back, so more goals are in the picture.";
  if (missed >= LOST) return 'Looking for the field. Show at least three goals.';
  const asks = [...GOAL_IDS, ...QUADRANTS].find((id) => spotIn(match, id).check);
  if (asks) {
    const { check, value } = spotIn(match, asks);
    return `${nameOf(asks)}: ${check[0].toLowerCase()}${check.slice(1)}.${value === null ? '' : ' Tap it to fix it.'}`;
  }
  const unseen = ZONES.filter((zone) => [...goalsLeftToRight(zone), zone].some((id) => spotIn(match, id)?.value === null));
  return unseen.length ? `Still to see: ${unseen.map((zone) => zoneName[zone]).join(', ')}` : 'Everything has been seen';
}

// On the camera picture

/** Whether the phone held still between two looks. Drawings from the last look would be in the wrong place while it moves. */
function isSteady(before, after) {
  const moved = Object.keys(after.goals).filter((id) => before?.goals[id]).map((id) => Math.hypot(before.goals[id].x - after.goals[id].x, before.goals[id].y - after.goals[id].y)).sort((a, b) => a - b);
  return moved.length > 0 && moved[moved.length >> 1] < Math.max(after.width, after.height) * 0.035;
}

/** Draws what was counted next to every real stack, so the two can be compared level by level. A ring means it's still reading. */
function Marks({ marks: { width, height, quarter, goals, toggles, robots, steady }, match }) {
  const least = Math.max(width, height) / 110;
  // The places are for the picture once it's upright. If the camera sends it on its side or upside down, the drawing has to turn too.
  const shape = quarter % 2 ? `0 0 ${height} ${width}` : `0 0 ${width} ${height}`;
  const lie = [null, `matrix(0 -1 1 0 0 ${width})`, `matrix(-1 0 0 -1 ${width} ${height})`, `matrix(0 1 -1 0 ${height} 0)`][quarter];
  return html`
    <svg class=${cx('marks', steady && 'steady')} viewBox=${shape} preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g transform=${lie}>
      ${robots?.map(({ x, y, wide, tall, side }) => html`<ellipse class=${cx('robot-ring', side)} cx=${x} cy=${y} rx=${wide} ry=${tall} />`)}
      ${Object.entries(toggles).map(([q, [a, b]]) => match.toggles[q].value !== null && html`<path class=${cx('toggle-mark', match.toggles[q].value)} d=${`M${a.x} ${a.y}L${b.x} ${b.y}`} />`)}
      ${Object.entries(goals).map(([id, { x, y, wide, tall }]) => {
        const { value } = match.goals[id], unit = Math.max(tall, least);
        return value === null
          ? html`<ellipse class="reading" cx=${x} cy=${y} rx=${wide * 1.5} ry=${wide * 0.75} />`
          : html`<g>${pins(value, x + wide * 1.2 + unit * 1.1, y, unit * 0.94, unit * 1.5, unit * 0.06, true)}</g>`;
      })}
    </g></svg>`;
}

// Corrections

const LOOKS = { unseen: 'Not seen yet', old: 'Not seen lately', fresh: 'Seen just now' };

/** Corrects one part of the field. What a person enters stays until they change it or ask the camera to look again. */
function ZoneFixer({ zone, change, onClose }) {
  const [editing, setEditing] = useState(null), { match } = model, now = Date.now();
  if (editing) {
    return html`<${StackEditor} key=${editing} goal=${editing} start=${match.goals[editing].value ?? []}
      save=${(halves) => change(setStack, halves, editing)} onClose=${() => setEditing(null)} />`;
  }
  const about = (spot) => html`<small class="muted">${spot.check ?? (spot.handling === 'edited' ? 'Entered by hand' : LOOKS[spotStatus(spot, now)])}</small>`;
  const again = (kind, id) => match[kind][id].value !== null && html`
    <button type="button" class="link" onClick=${() => change(lookAgain, kind, id)}><${Icon} name="eye" />Look again</button>`;
  return html`
    <${Dialog} key="zone" label=${zoneName[zone]} onClose=${onClose} wide>
      <header class="bar ends">
        <h2>${zoneName[zone]}</h2>
        <button type="button" class="link" onClick=${onClose}><b>Done</b></button>
      </header>
      <p class="muted">What you enter here stays, whatever the camera sees. Look again lets the camera fill it in.</p>
      ${goalsLeftToRight(zone).map((id) => html`
        <section class="card spot" key=${id}>
          <${StackGlyph} halves=${match.goals[id].value ?? []} kind=${GOALS[id].kind} unit=${11} />
          <div><strong>${GOALS[id].name}</strong>${about(match.goals[id])}</div>
          <div><button type="button" class="link" data-edit=${id} onClick=${() => setEditing(id)}><${Icon} name="pencil" />Edit stack</button>${again('goals', id)}</div>
        </section>`)}
      ${isQuadrant(zone) ? html`
        <section class="card">
          <${ToggleChoices} color=${match.toggles[zone].value} choose=${(color) => change(setToggle, color, zone)}>${about(match.toggles[zone])}<//>
          ${again('toggles', zone)}
        </section>` : html`<section class="card"><${RobotChips} change=${change} /></section>`}
    <//>`;
}
