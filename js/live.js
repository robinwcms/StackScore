// The live camera and the motion sensor. Sends one picture at a time to the worker and passes on the map.

// The map counts matching looks, not seconds. On a fast phone, a robot driving past a stack could then
// look like pins being taken off. Four looks a second is what the rules were tried with.
const BETWEEN_LOOKS = 250, SENSOR_WAIT = 3000; // ms

/** Which way is up in the picture's axes (x right, y down, z away from the phone). angle: screen.orientation.angle */
export function upInPicture({ x, y, z }, angle) {
  const turn = (angle * Math.PI) / 180, c = Math.cos(turn), s = Math.sin(turn);
  const up = [x * c - y * s, -(x * s + y * c), -z];
  // iPhones and Androids give opposite signs. Up is toward the top of the picture and, as the camera
  // looks down at the field, back toward the phone. Held sideways with the screen's rotation locked,
  // the picture lies on its side, and only the second part tells the two apart.
  return up[1] + up[2] > 0 ? up.map((v) => -v) : up;
}

/** Gravity on its own. Walking shakes the phone enough to tilt "up" by 10 degrees, so take that out if the phone can tell the two apart. */
export function gravityIn({ accelerationIncludingGravity: g, acceleration: a }) {
  if (g?.x == null) return null;
  const rest = a?.x == null ? g : { x: g.x - a.x, y: g.y - a.y, z: g.z - a.z };
  return Math.hypot(rest.x, rest.y, rest.z) > 5 ? rest : g;
}

/**
 * Call this from a tap: iPhones only ask for the camera and the motion sensor then.
 * onLook gets { map, found } after every look. When there is no map, `failed` says why:
 *   'sensor'  nothing from the motion sensor yet. It keeps waiting for it.
 *   'camera' or 'reader'  the camera or the worker stopped. Call stop().
 * Returns { stop, setMap }. Use setMap after a change by hand.
 */
export async function startLive(video, { map, practice }, onLook) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
  // Ask for the sensor first. After waiting for the camera, an iPhone no longer counts this as a tap.
  const motion = globalThis.DeviceMotionEvent;
  if (motion?.requestPermission && await motion.requestPermission().catch(() => 'denied') !== 'granted') throw new Error('motion');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  let up = null, stopped = false, worker = null, screenLock = null, lastLook = 0, changes = 0;
  const onMotion = (event) => {
    const gravity = gravityIn(event);
    if (!gravity) return;
    const now = upInPicture(gravity, globalThis.screen?.orientation?.angle ?? 0);
    up = up ? up.map((v, i) => v * 0.8 + now[i] * 0.2) : now; // smooth out what shaking is left
  };
  const stop = () => {
    stopped = true;
    removeEventListener('devicemotion', onMotion);
    worker?.terminate();
    screenLock?.release();
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  addEventListener('devicemotion', onMotion);
  try {
    video.srcObject = stream;
    await video.play();
    worker = new Worker(new URL('./live-worker.js', import.meta.url), { type: 'module' });
  } catch (error) {
    stop(); // or the camera would stay on
    throw error;
  }
  navigator.wakeLock?.request('screen').then((lock) => { if (stopped) lock.release(); else screenLock = lock; }).catch(() => {});

  const fail = (failed) => { if (!stopped) onLook({ map: null, found: false, failed }); };
  stream.getVideoTracks()[0].addEventListener('ended', () => fail('camera'));
  setTimeout(() => { if (!up) fail('sensor'); }, SENSOR_WAIT);

  const setMap = (changed) => worker.postMessage({ map: changed, practice, changes: ++changes });
  const next = async () => {
    if (stopped) return;
    const frame = up && video.videoWidth && !document.hidden ? await createImageBitmap(video).catch(() => null) : null;
    if (!frame) { setTimeout(next, 200); return; }
    const longest = Math.max(frame.width, frame.height);
    lastLook = performance.now();
    // A phone's normal lens is about 0.75 to 0.95 times the picture's longest side.
    if (!stopped) worker.postMessage({ frame, up, lenses: [0.72, 0.85, 1].map((k) => k * longest), at: Date.now() }, [frame]);
  };
  worker.onmessage = ({ data }) => {
    if (stopped) return;
    // A look that started before the last change by hand doesn't know about it.
    if (data.changes === changes) onLook(data);
    setTimeout(next, Math.max(0, lastLook + BETWEEN_LOOKS - performance.now()));
  };
  worker.onerror = () => fail('reader');
  setMap(map);
  next();
  return { stop, setMap };
}
