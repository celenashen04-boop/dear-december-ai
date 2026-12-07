import { env, pipeline, type TextClassificationPipeline } from '@huggingface/transformers';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/* Reads a letter and suggests one of the site's six feelings.
 * Model: SamLowe/roberta-base-go_emotions (ONNX, runs on this computer, no API key).
 * It was trained on GoEmotions: 58k Reddit comments hand-labelled with 27 emotions + neutral.
 * The first request downloads the model (~125 MB) into .model-cache; later requests are fast. */
const MODEL = 'SamLowe/roberta-base-go_emotions-onnx';
// Deployed functions have a read-only project folder; only the temporary cache is writable.
env.cacheDir = process.env.VERCEL ? join(tmpdir(), 'dear-december-models') : join(process.cwd(), '.model-cache');

// Which GoEmotions labels count toward which Dear December feeling.
const FEELING_OF: Record<string, string> = {
  joy: 'joyful', amusement: 'joyful', excitement: 'joyful', pride: 'joyful',
  gratitude: 'grateful', admiration: 'grateful', relief: 'grateful', approval: 'grateful',
  optimism: 'hopeful', desire: 'hopeful', curiosity: 'hopeful',
  sadness: 'homesick', grief: 'homesick', disappointment: 'homesick', remorse: 'homesick',
  nervousness: 'homesick', fear: 'homesick', embarrassment: 'homesick',
  love: 'tender', caring: 'tender',
};
const FEELINGS = ['hopeful', 'joyful', 'grateful', 'homesick', 'tender'];

const g = globalThis as unknown as { emotionModel?: Promise<TextClassificationPipeline> };
const load = pipeline as unknown as (task: string, model: string, options: object) => Promise<TextClassificationPipeline>;
const model = () => (g.emotionModel ??= load('text-classification', MODEL, { dtype: 'q8', device: 'cpu' }).catch(error => {
  g.emotionModel = undefined;
  throw error;
}));

export async function POST(request: Request) {
  let text = '';
  try { text = String((await request.json()).text ?? '').trim(); } catch {}
  if (text.length < 10) return Response.json({ error: 'Write a little more first.' }, { status: 400 });
  try {
    const classify = await model();
    const out = await classify(text.slice(0, 1500), { top_k: 28 });
    const labels = (Array.isArray(out[0]) ? out[0] : out) as { label: string; score: number }[];

    const score: Record<string, number> = Object.fromEntries(FEELINGS.map(f => [f, 0]));
    for (const { label, score: s } of labels) if (FEELING_OF[label]) score[FEELING_OF[label]] += s;
    const ranked = FEELINGS.map(f => ({ id: f, score: Math.min(1, score[f]) })).sort((a, b) => b.score - a.score);
    const [first, second] = ranked;

    // Weak or split signal: call it "a little of everything".
    const mixed = first.score < 0.25 || (second.score > 0.25 && second.score >= first.score * 0.75);
    const feeling = mixed ? 'mixed' : first.id;
    const confidence = mixed ? Math.max(0.3, 1 - first.score + second.score) / 1.3 : first.score;

    return Response.json({
      feeling,
      confidence: Math.round(Math.min(0.97, confidence) * 100) / 100,  // never claim 100%
      ranked: ranked.map(r => ({ id: r.id, score: Math.round(r.score * 100) / 100 })),
      raw: labels.slice(0, 5).map(l => ({ label: l.label, score: Math.round(l.score * 100) / 100 })),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('emotion model error', error);
    return Response.json({ error: 'December could not read the feeling right now.' }, { status: 503 });
  }
}
