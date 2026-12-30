/**
 * The 35 mm equivalent focal length from a photo's Exif data, or null. It makes the camera position
 * more exact. Works for JPEG and HEIC, because both hold the same Exif block somewhere in the file.
 */
export function focalLength35(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  for (let i = bytes.indexOf(0x45); i >= 0 && i + 20 < bytes.length; i = bytes.indexOf(0x45, i + 1)) {
    // "Exif", two zeros, then "II" or "MM" for the byte order
    if (view.getUint32(i) !== 0x45786966 || view.getUint16(i + 4) !== 0) continue;
    const start = i + 6, order = view.getUint16(start);
    if (order !== 0x4949 && order !== 0x4d4d) continue;
    try {
      return readFocal(view, start, order === 0x4949);
    } catch {
      return null;   // cut off or damaged
    }
  }
  return null;
}

function readFocal(view, start, little) {
  const find = (directory, wanted) => {
    const count = view.getUint16(directory, little);
    for (let n = 0; n < count; n++) {
      const entry = directory + 2 + n * 12;
      if (view.getUint16(entry, little) !== wanted) continue;
      // Type 3 is a 16-bit number, everything else used here is 32-bit.
      return view.getUint16(entry + 2, little) === 3 ? view.getUint16(entry + 8, little) : view.getUint32(entry + 8, little);
    }
    return null;
  };
  const details = find(start + view.getUint32(start + 4, little), 0x8769);
  const focal = details === null ? null : find(start + details, 0xa405);
  return focal > 0 ? focal : null;
}
