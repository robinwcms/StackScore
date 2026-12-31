// Reads the live camera away from the page, one look at a time, and keeps the field map.
import { newTrack, takeLook } from './core/livelook.js';
import { addLook, newMap } from './core/livemap.js';

let state = newTrack(), map = newMap(), practice = false, changes = 0, canvas = null;

self.onmessage = ({ data }) => {
  // At the start, and after every change by hand.
  if (data.map) { ({ map, practice, changes } = data); return; }
  const { frame, up, lenses, at } = data, { width, height } = frame;
  if (canvas?.width !== width || canvas.height !== height) canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(frame, 0, 0);
  frame.close();
  try {
    const look = takeLook(state, context.getImageData(0, 0, width, height), { up, lenses });
    state = look.state;
    if (look.reading) map = addLook(map, look.reading, at, practice);
    self.postMessage({ map, found: !!look.reading, changes });
  } catch (error) {
    state = newTrack();
    self.postMessage({ map, found: false, changes, failed: String(error) });
  }
};
