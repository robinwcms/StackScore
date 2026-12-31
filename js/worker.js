// Reads photos away from the page, so the screen never freezes.
import { analyzePhoto } from './core/analyzer.js';

self.onmessage = ({ data: { id, image, corners, focal35, turn } }) => {
  try {
    self.postMessage({ id, analysis: forCard(analyzePhoto(image, corners, focal35, turn)) });
  } catch (error) {
    self.postMessage({ id, failed: String(error) });
  }
};

/** Everything but the camera, which the score sheet has no use for. */
function forCard(result) {
  if (!result) return null;
  const { goals, toggles, orientation, orientationConfidence } = result;
  return { goals, toggles, orientation, orientationConfidence };
}
