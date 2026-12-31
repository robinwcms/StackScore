// The live camera. Sends one picture at a time to the worker and passes on what it found.

// The match counts looks that agree, not seconds. On a fast phone, a robot driving past a stack could then
// look like pins being taken off, so never look more often than the rules were tried with.
const BETWEEN_LOOKS = 250; // ms

/**
 * onLook gets { match, marks } after every look. marks is null when the field wasn't found, see takeLook() in core/livelook.js.
 * onStop gets 'camera' or 'reader' when one of them stops by itself.
 * Returns { stop, setMatch }. Use setMatch after a change by hand, because the worker has its own copy.
 * Throws what the browser says when it can't start the camera, and 'unsupported' when it doesn't know how to.
 */
export async function startLive(video, { match, practice }, onLook, onStop) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  let stopped = false, worker = null, screenLock = null, lastLook = 0, changes = 0;
  const stop = () => {
    stopped = true;
    worker?.terminate();
    screenLock?.release();
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  try {
    video.srcObject = stream;
    await video.play();
    worker = new Worker(new URL('./live-worker.js', import.meta.url), { type: 'module' });
  } catch (error) {
    stop(); // or the camera would stay on
    throw error;
  }
  navigator.wakeLock?.request('screen').then((lock) => { if (stopped) lock.release(); else screenLock = lock; }).catch(() => {});

  const giveUp = (why) => { if (!stopped) onStop(why); };
  stream.getVideoTracks()[0].addEventListener('ended', () => giveUp('camera'));

  const setMatch = (changed) => worker.postMessage({ match: changed, practice, changes: ++changes });
  const next = async () => {
    if (stopped) return;
    const frame = video.videoWidth && !document.hidden ? await createImageBitmap(video).catch(() => null) : null;
    if (!frame) { setTimeout(next, 200); return; }
    lastLook = performance.now();
    if (!stopped) worker.postMessage({ frame, at: Date.now() }, [frame]);
  };
  worker.onmessage = ({ data }) => {
    if (stopped) return;
    // A look that started before the last change by hand doesn't know about it.
    if (data.changes === changes) onLook(data);
    setTimeout(next, Math.max(0, lastLook + BETWEEN_LOOKS - performance.now()));
  };
  worker.onerror = () => giveUp('reader');
  setMatch(match);
  next();
  return { stop, setMatch };
}

/** Some privacy settings hand back made-up pixels, which would give a made-up score. */
export function pixelsAreHidden() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgb(200, 100, 40)';
  context.fillRect(0, 0, 8, 8);
  const { data } = context.getImageData(0, 0, 8, 8);
  for (let i = 0; i < data.length; i += 4) {
    if (Math.abs(data[i] - 200) > 8 || Math.abs(data[i + 1] - 100) > 8 || Math.abs(data[i + 2] - 40) > 8) return true;
  }
  return false;
}
