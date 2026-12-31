// The live screen: point the phone at the field, and the app fills in its own copy of it.
import { useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { applyPhoto, newCard } from '../core/card.js';
import { GOALS, GOAL_IDS, QUADRANTS, ZONES, goalsLeftToRight, isQuadrant, zoneName } from '../core/field.js';
import { forMatch, lookAgain, mapReading, mapState, newMap, seenCount, setSpot, spotStatus } from '../core/livemap.js';
import { newState } from '../core/scoring.js';
import { startLive } from '../live.js';
import { model } from '../model.js';
import { pixelsAreHidden } from '../photos.js';
import { BigButton, Confirm, Dialog, Icon, PhotoButtons, cx, html } from './common.js';
import { FieldMap, StackGlyph } from './field.js';
import { SaveWarning, ScoreBoard, StackEditor, ToggleChoices } from './score.js';

const PROBLEMS = {
  // iPhones keep the answer until the browser is closed. Other phones have a setting for each site.
  motion: "StackScore needs the motion sensor to know which way is up. On an iPhone, close the browser completely, open StackScore again and tap Allow. On other phones, allow motion sensors for this site in the browser's settings.",
  sensor: "This device isn't sharing a motion sensor, so StackScore can't tell which way is up. Live scoring needs a phone or a tablet that has one.",
  NotAllowedError: "StackScore isn't allowed to use the camera. Allow it for this site in your browser's settings, then start again.",
  NotFoundError: 'There is no camera on this device.',
  NotReadableError: 'Another app may be using the camera. Close it, then start again.',
  unsupported: "This browser doesn't let websites use the camera. Try Safari or Chrome.",
  colors: "This browser's privacy settings hide camera colors from websites. Allow canvas access for this site, or use another browser.",
  camera: 'The camera was turned off. Start it again to go on.',
  reader: 'Live scoring stopped working. Reload the page, then start again.',
  other: "The camera couldn't be started. Try again.",
};
/** This many looks in a row without the field before saying so. One missed look is normal while the phone moves. */
const LOST = 4;

const spotIn = (map, id) => map.goals[id] ?? map.rollers[id];
const goalPlace = (id) => (isQuadrant(GOALS[id].zone) ? `${zoneName[GOALS[id].zone]}, ${GOALS[id].name.toLowerCase()}` : GOALS[id].name);

export function Live() {
  const video = useRef(), running = useRef(null);  // what startLive() gave back
  const attempt = useRef(null);                    // set from the tap on Start until the camera is off
  const [phase, setPhase] = useState('off');      // 'off' | 'starting' | 'on'
  const [problem, setProblem] = useState(null);   // a key of PROBLEMS
  const [missed, setMissed] = useState(LOST);     // looks in a row that didn't find the field
  const [shape, setShape] = useState(9 / 16);     // of the camera picture
  const [zone, setZone] = useState(null);         // the part of the field being corrected
  const [confirms, setConfirms] = useState(false);
  const map = model.liveMap ?? newMap(), seen = seenCount(map), on = phase !== 'off';

  const stop = () => {
    attempt.current = null;
    running.current?.stop();
    running.current = null;
  };
  const pause = (why = null) => { stop(); setPhase('off'); setProblem(why); model.save(); };

  const onLook = ({ map: next, found, failed }) => {
    if (next) {
      setProblem(null);
      setMissed((n) => (found ? 0 : n + 1));
      model.showLook(next);
    } else if (failed === 'sensor') setProblem('sensor'); // it may still wake up, so keep waiting
    else pause(failed);
  };

  // Nothing here may wait before startLive(), because iPhones only ask for the sensor during the tap itself.
  const start = () => {
    if (pixelsAreHidden()) { setProblem('colors'); return; }
    stop();
    const mine = attempt.current = {}, current = () => attempt.current === mine;
    setPhase('starting');
    setProblem(null);
    setMissed(LOST);
    startLive(video.current, { map, practice: model.practice }, (look) => { if (current()) onLook(look); }).then(
      (live) => { if (current()) { running.current = live; setPhase('on'); } else live.stop(); },
      (error) => { if (current()) pause(PROBLEMS[error.message] ? error.message : PROBLEMS[error.name] ? error.name : 'other'); });
  };

  useEffect(() => {
    const hide = () => { if (document.hidden && attempt.current) pause(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); stop(); };
  }, []);

  /** A change by hand. The reader has its own copy of the map, so it has to hear about it. */
  const change = (edit, ...details) => {
    const next = edit(model.liveMap ?? newMap(), ...details);
    model.set({ liveMap: next });
    running.current?.setMap(next);
  };

  const measure = ({ target: { videoWidth: w, videoHeight: h } }) => { if (w && h) setShape(w / h); };

  const card = applyPhoto(newCard(), mapReading(map), 0), now = Date.now();
  // The bonus chosen on the home screen moves into the score sheet too, so both show the same score.
  const state = mapState(map, { ...newState(), autonomous: model.nextAutonomous });
  return html`
    <main class="screen live">
      <header class="bar">
        <button type="button" class="link" onClick=${() => model.go('home')}><${Icon} name="back" />Home</button>
        <h1 tabindex="-1">Live score</h1>
        ${seen > 0 && html`<button type="button" class="link" onClick=${() => setConfirms(true)}>New match</button>`}
      </header>

      <div class=${cx('viewer', on && 'on', shape < 1 && 'tall')}>
        <video ref=${video} hidden=${!on} playsinline muted aria-label="What the camera sees" style=${{ aspectRatio: String(shape) }} onLoadedMetadata=${measure} onResize=${measure}></video>
        <div class="viewer-side">
          <${ScoreBoard} state=${state} />
          <p class="seen"><b>${seen} of 13</b> seen${on && model.practice ? ', practice run' : ''}</p>
          <p class="live-status" role="status">${statusLine(phase, missed, map)}</p>
          ${!on && html`<${StartCard} seen=${seen} explains=${!problem} start=${start} />`}
          ${seen > 0 && html`<${BigButton} filled=${on} icon="check" onClick=${() => { stop(); model.finishLive(model.liveMap); }}>Finish<//>`}
        </div>
      </div>
      ${problem && html`
        <section class="stack-gap">
          <p class="card notice" role="alert"><${Icon} name="warning" /><span>${PROBLEMS[problem]} You can also score from a photo.</span></p>
          <${PhotoButtons} />
        </section>`}

      <div class="live-map">
        <${FieldMap} card=${card} open=${setZone} status=${(id) => spotStatus(spotIn(map, id), now)} />
        <p class="muted small centered">A question mark hasn't been seen yet, faded wasn't seen lately, and a yellow dot needs a check. Tap a part of the field to fix it.
          The autonomous bonus and Midfield robots are entered after Finish.</p>
      </div>
      <${SaveWarning} />

      ${zone && html`<${ZoneFixer} zone=${zone} map=${map} change=${change} onClose=${() => setZone(null)} />`}
      ${confirms && html`<${Confirm} title="Start a new match?" text="What the camera has seen so far will be deleted." action="New match"
        onConfirm=${() => change(newMap)} onClose=${() => setConfirms(false)} />`}
    </main>`;
}

function statusLine(phase, missed, map) {
  if (phase === 'off') return '';
  if (phase === 'starting') return 'Starting the camera.';
  if (missed >= LOST) return "Can't find the field. Show at least three goals.";
  const asks = [...GOAL_IDS, ...QUADRANTS].filter((id) => spotIn(map, id).check);
  if (asks.length) {
    const [id] = asks, reason = spotIn(map, id).check;
    return `${GOALS[id] ? goalPlace(id) : `${zoneName[id]}, toggle`}: ${reason[0].toLowerCase()}${reason.slice(1)}.${spotIn(map, id).value === null ? '' : ' Tap it to fix it.'}`;
  }
  const unseen = ZONES.filter((zone) => [...goalsLeftToRight(zone), zone].some((id) => spotIn(map, id)?.value === null));
  return unseen.length ? `Still to see: ${unseen.map((zone) => zoneName[zone]).join(', ')}.` : 'Everything has been seen. Keep looking, or finish.';
}

/** While the camera is off. */
function StartCard({ seen, explains, start }) {
  const setPractice = (practice) => model.set({ practice, liveMap: model.liveMap && !practice ? forMatch(model.liveMap) : model.liveMap });
  return html`
    <section class="card">
      ${explains && html`<p>${seen
        ? 'The camera is off. What it has seen so far is saved.'
        : 'Point the phone at the field from any side, with at least three goals in view. Walk around until everything has been seen.'}</p>`}
      <label class="switch"><span>Practice or skills run<small class="muted">Black goals can be empty</small></span>
        <input type="checkbox" checked=${model.practice} onChange=${(e) => setPractice(e.target.checked)} /></label>
      <${BigButton} filled icon="live" onClick=${start}>${seen ? 'Continue' : 'Start'}<//>
    </section>`;
}

const LOOKS = { unseen: 'Not seen yet', old: 'Not seen lately', fresh: 'Seen just now' };

/** Corrects one part of the field. What a person enters stays until they change it or ask the camera to look again. */
function ZoneFixer({ zone, map, change, onClose }) {
  const [editing, setEditing] = useState(null), now = Date.now();
  if (editing) {
    return html`<${StackEditor} key=${editing} goal=${editing} start=${map.goals[editing].value ?? []} crop=${null}
      save=${(halves) => change(setSpot, 'goals', editing, halves, Date.now())} onClose=${() => setEditing(null)} />`;
  }
  const about = (spot) => html`<small class="muted">${spot.check ?? (spot.handling === 'edited' ? 'Entered by hand' : LOOKS[spotStatus(spot, now)])}</small>`;
  const again = (kind, id) => map[kind][id].value !== null && html`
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
          <${StackGlyph} halves=${map.goals[id].value ?? []} kind=${GOALS[id].kind} unit=${11} />
          <div><strong>${GOALS[id].name}</strong>${about(map.goals[id])}</div>
          <div><button type="button" class="link" data-edit=${id} onClick=${() => setEditing(id)}><${Icon} name="pencil" />Edit stack</button>${again('goals', id)}</div>
        </section>`)}
      ${isQuadrant(zone) && html`
        <section class="card">
          <${ToggleChoices} color=${map.rollers[zone].value} choose=${(color) => change(setSpot, 'rollers', zone, color, Date.now())}>${about(map.rollers[zone])}<//>
          ${again('rollers', zone)}
        </section>`}
    <//>`;
}
