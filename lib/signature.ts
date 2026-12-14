// The signature image saved with each attendance record.
//
// The pad on screen is as wide as the phone or PC and is drawn at the
// device's pixel density, so a straight copy is large (about 20 KB) and
// stretched to whatever shape the screen has. Instead the image is cropped
// to the ink, keeps its shape, is scaled down to fit SIGNATURE_BOX, and its
// colours are reduced to white plus a few shades of the pen colour, which
// PNG compresses well. The register PDF prints a signature about
// 110 x 22 pt, so this is still several times the printed resolution, at
// about a fifth of the size.

export const SIGNATURE_BOX = { width: 360, height: 120 };

// White space kept around the ink, in the pad's CSS pixels.
const MARGIN = 6;

// Pen colour, and the number of shades kept (white, two blends, full ink).
export const PEN_COLOR = "#0d2442";
const INK = [1, 3, 5].map((i) => parseInt(PEN_COLOR.slice(i, i + 2), 16));
const SHADES = 4;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Stroke {
  points: { x: number; y: number }[];
}

// The area the strokes cover, plus a margin, clipped to the pad.
// Null when nothing was drawn.
export function inkBox(strokes: Stroke[], padWidth: number, padHeight: number): Box | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (minX === Infinity) return null;
  const x = Math.max(0, Math.floor(minX - MARGIN));
  const y = Math.max(0, Math.floor(minY - MARGIN));
  const right = Math.min(padWidth, Math.ceil(maxX + MARGIN));
  const bottom = Math.min(padHeight, Math.ceil(maxY + MARGIN));
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y };
}

// Output size for a crop of width x height CSS pixels: fits inside the box,
// keeps the shape, and never enlarges past the pixels the pad really has
// (maxScale is the pad's pixel density).
export function fitInBox(width: number, height: number, maxScale: number, box = SIGNATURE_BOX) {
  const scale = Math.min(box.width / width, box.height / height, maxScale);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// Snaps every pixel to white, full ink or one of the blends between them,
// by how dark it is. Works in place on RGBA pixel data.
export function reduceShades(data: Uint8ClampedArray, ink = INK, shades = SHADES): void {
  const inkLight = ink[0] * 0.299 + ink[1] * 0.587 + ink[2] * 0.114;
  const steps = shades - 1;
  for (let i = 0; i < data.length; i += 4) {
    const light = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    const amount = Math.min(1, Math.max(0, (255 - light) / (255 - inkLight)));
    const k = Math.round(amount * steps) / steps;
    data[i] = Math.round(255 - k * (255 - ink[0]));
    data[i + 1] = Math.round(255 - k * (255 - ink[1]));
    data[i + 2] = Math.round(255 - k * (255 - ink[2]));
    data[i + 3] = 255;
  }
}

// PNG of the drawn signature on white, ready to upload.
export function exportSignature(canvas: HTMLCanvasElement, strokes: Stroke[]): Promise<Blob> {
  // pixels per CSS pixel, as set by the pad's resize handler
  const ratio = canvas.offsetWidth > 0 ? canvas.width / canvas.offsetWidth : 1;
  const box = inkBox(strokes, canvas.width / ratio, canvas.height / ratio);
  if (!box) return Promise.reject(new Error("Please sign in the box first."));
  const size = fitInBox(box.width, box.height, ratio);

  const out = document.createElement("canvas");
  out.width = size.width;
  out.height = size.height;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, box.x * ratio, box.y * ratio, box.width * ratio, box.height * ratio, 0, 0, out.width, out.height);
  const pixels = ctx.getImageData(0, 0, out.width, out.height);
  reduceShades(pixels.data);
  ctx.putImageData(pixels, 0, 0);
  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not save the signature."))), "image/png"),
  );
}
