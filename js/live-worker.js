// Reads the live camera away from the page, one look at a time, and keeps the match up to date.
import { newLook, robotMarks, takeLook } from './core/livelook.js';
import { addLook, newMatch } from './core/match.js';

let state = newLook(), match = newMatch(), practice = false, changes = 0, canvas = null;

self.onmessage = ({ data }) => {
  // At the start, and after every change by hand.
  if (data.match) { ({ match, practice, changes } = data); return; }
  const { frame, at } = data, { width, height } = frame;
  if (canvas?.width !== width || canvas.height !== height) canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(frame, 0, 0);
  frame.close();
  let marks = null;
  try {
    const look = takeLook(state, context.getImageData(0, 0, width, height));
    ({ state, marks } = look);
    if (look.reading) {
      match = addLook(match, look.reading, at, practice);
      marks.robots = robotMarks(match, look.reading.camera);
    }
  } catch (error) {
    // One bad picture shouldn't end the match. Start looking for the field again.
    console.error(error);
    state = newLook();
  }
  self.postMessage({ match, marks, changes });
};
