'use client';
/* Photo helpers for the letter page (browser only).
 * 1. shrinkPhoto: downsizes an uploaded photo to a JPEG data URL (max 1200px) so it can travel with the letter.
 * 2. findFaces:   MediaPipe face detector (BlazeFace, short range) runs here in the browser.
 *                 Model + wasm are served from /public/mediapipe, so nothing is sent to Google.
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

export async function findFaces(photo: string): Promise<{ boxes: Box[]; crops: string[] }> {
  const img = await loadImage(photo);
  const W = img.naturalWidth, H = img.naturalHeight;
  const found = (await getDetector()).detect(img).detections;
  const boxes: Box[] = [], crops: string[] = [];
  for (const d of found.slice(0, 8)) {
    const b = d.boundingBox; if (!b) continue;
    // Pad the box a little so the whole face (forehead, chin) is in the crop.
    const pad = b.width * 0.2, x = Math.max(0, b.originX - pad), y = Math.max(0, b.originY - pad * 1.4);
    const w = Math.min(W - x, b.width + pad * 2), h = Math.min(H - y, b.height + pad * 2.2);
    const c = document.createElement('canvas'); c.width = c.height = 224;
    c.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, 224, 224);
    crops.push(c.toDataURL('image/jpeg', 0.9));
    boxes.push({ x: b.originX / W, y: b.originY / H, w: b.width / W, h: b.height / H });
  }
  return { boxes, crops };
}

export async function readFaces(crops: string[]): Promise<FaceRead> {
  const r = await fetch('/api/face-emotion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ faces: crops }) });
  if (!r.ok) throw Error('face read failed');
  return r.json();
}
