import { env, pipeline, RawImage, type ImageClassificationPipeline } from '@huggingface/transformers';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { EXPRESSION_FEELING, TREE_FEELINGS } from '@/app/lib/feelings';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/* Reads the expression on each face cropped from a holiday photo.
 * The browser finds the faces first (MediaPipe face detector, see app/lib/faces.ts)
 * and sends small face crops here, so the full photo never needs to be classified.
 * Model: dima806/facial_emotions_image_detection (ViT trained on FER-2013 style faces,
 * ONNX copy Xenova/facial_emotions_image_detection). Runs on this computer, no API key.
 * Labels: happy, sad, angry, fear, surprise, disgust, neutral, each mapped to one of the 4 tree colours below. */
const MODEL = 'Xenova/facial_emotions_image_detection';
env.cacheDir = process.env.VERCEL ? join(tmpdir(), 'dear-december-models') : join(process.cwd(), '.model-cache');

// Every expression maps to one of the tree's 4 coloured feelings; see app/lib/feelings.ts.
const FEELING_OF = EXPRESSION_FEELING;
const FEELINGS = TREE_FEELINGS as readonly string[];
const MAX_FACES = 8;

const g = globalThis as unknown as { faceModel?: Promise<ImageClassificationPipeline> };
const load = pipeline as unknown as (task: string, model: string, options: object) => Promise<ImageClassificationPipeline>;
const model = () => (g.faceModel ??= load('image-classification', MODEL, { dtype: 'q8', device: 'cpu' }).catch(error => {
  g.faceModel = undefined;
  throw error;
}));

export async function POST(request: Request) {
  if (Number(request.headers.get('content-length')) > 1_000_000) return Response.json({ error: 'Those faces are a little too large.' }, { status: 413 });
  let faces: string[] = [];
  try { faces = (await request.json()).faces; } catch {}
  if (!Array.isArray(faces) || faces.some(f => typeof f !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(f)))
    return Response.json({ error: 'Send face crops as image data URLs.' }, { status: 400 });
  faces = faces.slice(0, MAX_FACES);
  if (!faces.length) return Response.json({ faces: [], feeling: null, scores: {} });

  try {
    const classify = await model();
    const results = [];
    for (const face of faces) {
      const bytes = Buffer.from(face.split(',')[1], 'base64');
      const image = await RawImage.fromBlob(new Blob([bytes]));
      const out = await classify(image, { top_k: 7 }) as { label: string; score: number }[];
      results.push({ expression: out[0].label, feeling: FEELING_OF[out[0].label], confidence: Math.round(Math.min(0.97, out[0].score) * 100) / 100, all: out.map(o => ({ label: o.label, score: Math.round(o.score * 100) / 100 })) });
    }

    // Each face votes for the feeling of its clearest expression, weighted by how sure the model is.
    // (Summing every probability would favour homesick, which collects 4 of the 7 expressions.)
    const scores: Record<string, number> = Object.fromEntries(FEELINGS.map(f => [f, 0]));
    for (const r of results) scores[FEELING_OF[r.expression]] += r.confidence / results.length;
    const [top] = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    return Response.json({
      faces: results.map(({ expression, feeling, confidence }) => ({ expression, feeling, confidence })),
      feeling: top[0],
      scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, Math.round(v * 100) / 100])),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('face model error', error);
    return Response.json({ error: 'December could not read the faces right now.' }, { status: 503 });
  }
}
