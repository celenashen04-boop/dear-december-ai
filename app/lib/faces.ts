'use client';
/* Photo helpers for the letter page (browser only).
 * 1. shrinkPhoto: downsizes an uploaded photo to a JPEG data URL (max 1200px) so it can travel with the letter.
 * 2. findFaces:   MediaPipe face detector (BlazeFace, short range) runs here in the browser.
 *                 Model + wasm are served from /public/mediapipe, so nothing is sent to Google.
 *                 BlazeFace shrinks what it sees to 128 px, so small faces in group photos vanish.
 *                 To catch them it also scans the photo in overlapping tiles (2×2, 3×3, 4×4) and merges the results.
 * 3. readFaces:   sends only the small face crops to /api/face-emotion. */
import type { FaceDetector } from '@mediapipe/tasks-vision';

export type Box = { x: number; y: number; w: number; h: number };   // fractions of the photo, 0–1
export type FaceRead = { faces: { expression: string; feeling: string; confidence: number }[]; feeling: string | null; scores: Record<string, number> };

let detector: Promise<FaceDetector> | null = null;
function getDetector() {
  return detector ??= (async () => {
    const { FilesetResolver, FaceDetector } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks('/mediapipe');
    return FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/mediapipe/blaze_face_short_range.tflite' },
      runningMode: 'IMAGE', minDetectionConfidence: 0.5,
    });
  })();
}

const loadImage = (src: string) => new Promise<HTMLImageElement>((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

export async function shrinkPhoto(file: File, max = 1200) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    let q = 0.82, data = c.toDataURL('image/jpeg', q);
    while (data.length > 560_000 && q > 0.4) data = c.toDataURL('image/jpeg', q -= 0.12);
    return data;
  } finally { URL.revokeObjectURL(url); }
}

type Hit = { x: number; y: number; w: number; h: number; score: number };   // pixels in the photo
const GRIDS = [1, 2, 3, 4];     // whole photo, then 2×2, 3×3 and 4×4 tiles
const OVERLAP = 0.3;            // each tile reaches 30% into its neighbours so no face is only ever cut in half
const EDGE = 3;                 // px: a box touching a tile's inner edge is a cut-off face; the neighbouring tile sees it whole
const MAX_FACES = 12;
const OUTLIER = 3;              // in a group photo, a box over 3× the typical face width is a shadow or pattern, not a face

/** Runs the detector on the whole photo and on overlapping tiles, in photo pixels. */
async function detectAll(img: HTMLImageElement, W: number, H: number) {
  const det = await getDetector();
  const hits: Hit[] = [];
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  for (const n of GRIDS) {
    const tw = Math.min(W, Math.round(W / n * (1 + OVERLAP))), th = Math.min(H, Math.round(H / n * (1 + OVERLAP)));
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const tx = n === 1 ? 0 : Math.round((W - tw) * c / (n - 1)), ty = n === 1 ? 0 : Math.round((H - th) * r / (n - 1));
      canvas.width = tw; canvas.height = th;
      ctx.drawImage(img, tx, ty, tw, th, 0, 0, tw, th);
      for (const d of det.detect(canvas).detections) {
        const b = d.boundingBox; if (!b) continue;
        const cut = (tx > 0 && b.originX < EDGE) || (ty > 0 && b.originY < EDGE)
          || (tx + tw < W && b.originX + b.width > tw - EDGE) || (ty + th < H && b.originY + b.height > th - EDGE);
        if (cut) continue;
        hits.push({ x: tx + b.originX, y: ty + b.originY, w: b.width, h: b.height, score: d.categories[0]?.score ?? 0 });
      }
    }
  }
  return hits;
}

/** Keeps the surest box for each face: drops any box that mostly overlaps a surer one, then drops boxes far bigger than the rest. */
function merge(hits: Hit[]) {
  const kept: Hit[] = [];
  for (const h of [...hits].sort((a, b) => b.score - a.score)) {
    const same = kept.some(k => {
      const ix = Math.max(0, Math.min(h.x + h.w, k.x + k.w) - Math.max(h.x, k.x));
      const iy = Math.max(0, Math.min(h.y + h.h, k.y + k.h) - Math.max(h.y, k.y));
      return ix * iy > 0.4 * Math.min(h.w * h.h, k.w * k.h);
    });
    if (!same) kept.push(h);
  }
  if (kept.length < 3) return kept;
  const widths = kept.map(k => k.w).sort((a, b) => a - b), typical = widths[Math.floor(widths.length / 2)];
  return kept.filter(k => k.w <= typical * OUTLIER);
}

export async function findFaces(photo: string): Promise<{ boxes: Box[]; crops: string[] }> {
  const img = await loadImage(photo);
  const W = img.naturalWidth, H = img.naturalHeight;
  // The surest faces (max 12), shown left to right.
  const faces = merge(await detectAll(img, W, H)).slice(0, MAX_FACES).sort((a, b) => a.x - b.x);
  const boxes: Box[] = [], crops: string[] = [];
  for (const b of faces) {
    // Pad the box a little so the whole face (forehead, chin) is in the crop.
    const pad = b.w * 0.2, x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad * 1.4);
    const w = Math.min(W - x, b.w + pad * 2), h = Math.min(H - y, b.h + pad * 2.2);
    const c = document.createElement('canvas'); c.width = c.height = 224;
    c.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, 224, 224);
    crops.push(c.toDataURL('image/jpeg', 0.9));
    boxes.push({ x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H });
  }
  return { boxes, crops };
}

export async function readFaces(crops: string[]): Promise<FaceRead> {
  const r = await fetch('/api/face-emotion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ faces: crops }) });
  if (!r.ok) throw Error('face read failed');
  return r.json();
}
