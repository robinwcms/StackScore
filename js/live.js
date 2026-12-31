// The live camera and the motion sensor. Sends one picture at a time to the worker and passes on the map.

/** Which way is up in the picture's axes (x right, y down, z away from the phone). angle: screen.orientation.angle */
export function upInPicture({ x, y, z }, angle) {
  const turn = (angle * Math.PI) / 180, c = Math.cos(turn), s = Math.sin(turn);
  const up = [x * c - y * s, -(x * s + y * c), -z];
  // iPhones and Androids give opposite signs. Up is always toward the top of the picture.
  return up[1] > 0 ? up.map((v) => -v) : up;
}

/**
 * Call this from a tap: iPhones only ask for the camera and the motion sensor then.
 * onLook gets { map, found } after every look. Returns { stop, setMap }. Use setMap after a change by hand.
 */
export async function startLive(video, { map, practice }, onLook) {
  // Ask for the sensor first. After waiting for the camera, an iPhone no longer counts this as a tap.
  const motion = globalThis.DeviceMotionEvent;
  if (motion?.requestPermission && await motion.requestPermission() !== 'granted') throw new Error('motion');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  let up = null, stopped = false;
  const onMotion = ({ accelerationIncludingGravity: g }) => {
    if (g?.x == null) return;
    const now = upInPicture(g, globalThis.screen?.orientation?.angle ?? 0);
    up = up ? up.map((v, i) => v * 0.8 + now[i] * 0.2) : now; // smooth out shaking
  };
  addEventListener('devicemotion', onMotion);
  video.srcObject = stream;
  await video.play();

  const worker = new Worker(new URL('./live-worker.js', import.meta.url), { type: 'module' });
  worker.postMessage({ map, practice });
  const next = async () => {
    if (stopped) return;
    if (!up || !video.videoWidth || document.hidden) { setTimeout(next, 200); return; }
    const frame = await createImageBitmap(video), longest = Math.max(frame.width, frame.height);
    // A phone's normal lens is about 0.75 to 0.95 times the picture's longest side.
    worker.postMessage({ frame, up, lenses: [0.72, 0.85, 1].map((k) => k * longest), at: Date.now() }, [frame]);
  };
  worker.onmessage = ({ data }) => { if (!stopped) { onLook(data); next(); } };
  worker.onerror = () => { if (!stopped) onLook({ map: null, found: false, failed: 'The reader stopped' }); };
  next();
  return {
    setMap: (changed) => worker.postMessage({ map: changed, practice }),
    stop() {
      stopped = true;
      removeEventListener('devicemotion', onMotion);
      worker.terminate();
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    },
  };
}
