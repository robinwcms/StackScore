// Opens photos, turns them upright, sizes them down and hands their pixels to the reader.
import { focalLength35 } from './exif.js';

const LONGEST_SIDE = 3000;

/** bytes: the photo file as an ArrayBuffer. Throws when the browser can't open it. */
export async function loadPhoto(bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('not a picture'));
      image.src = url;
    });
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h) throw new Error('empty image');
    const scale = Math.min(1, LONGEST_SIDE / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, width: canvas.width, height: canvas.height, focal35: focalLength35(bytes) };
  } finally {
    URL.revokeObjectURL(url);
  }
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

let worker = null, nextId = 0;
const waiting = new Map();

/** Called when the page opens, so the reader is ready even if the connection drops. */
export function startReader() {
  if (worker) return;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.failed) job?.reject(new Error(data.failed)); else job?.resolve(data.analysis);
  };
  worker.onerror = () => {
    for (const job of waiting.values()) job.reject(new Error('The reader stopped'));
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
}

/** corners are in pixels of the sized-down photo. Resolves to null if they can't belong to a field. */
export function readPhoto(photo, corners, turn) {
  return new Promise((resolve, reject) => {
    startReader();
    const { width, height, data } = photo.canvas.getContext('2d').getImageData(0, 0, photo.width, photo.height);
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, image: { width, height, data }, corners, focal35: photo.focal35, turn }, [data.buffer]);
  });
}
