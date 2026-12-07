// Server only. Reads a letter's general feeling as one of the tree's 4 LED feelings.
// Used when a letter is sent (/api/letters) and by /api/emotion for testing.
//
// Words: SamLowe/roberta-base-go_emotions (ONNX, runs on this computer, no API key).
//   GoEmotions = 58k Reddit comments hand-labelled with 27 emotions + neutral.
//   The first call downloads the model (~125 MB) into .model-cache.
// Photo: the expressions of the faces in the attached photo (see /api/face-emotion).
// Final feeling: 70% words + 30% faces; words only if there is no photo with faces.
// The 4 feelings: joy (red), sadness (green), anger (blue), surprise (yellow).
import { env, pipeline, type TextClassificationPipeline } from '@huggingface/transformers';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { EXPRESSION_FEELING, TREE_FEELINGS } from './feelings';

// Deployed functions have a read-only project folder; only the temporary cache is writable.
env.cacheDir = process.env.VERCEL ? join(tmpdir(), 'dear-december-models') : join(process.cwd(), '.model-cache');
const MODEL = 'SamLowe/roberta-base-go_emotions-onnx';

// GoEmotions label -> tree feeling. neutral and desire (wanting, which can be happy or longing) count for nothing.
const WORD_FEELING: Record<string, string> = {
  joy: 'joy', amusement: 'joy', excitement: 'joy', pride: 'joy', love: 'joy', gratitude: 'joy',
  admiration: 'joy', relief: 'joy', approval: 'joy', caring: 'joy', optimism: 'joy',
  sadness: 'sadness', grief: 'sadness', disappointment: 'sadness', remorse: 'sadness',
  fear: 'sadness', nervousness: 'sadness', embarrassment: 'sadness',
  anger: 'anger', annoyance: 'anger', disgust: 'anger', disapproval: 'anger',
  surprise: 'surprise', realization: 'surprise', curiosity: 'surprise', confusion: 'surprise',
};

const g = globalThis as unknown as { emotionModel?: Promise<TextClassificationPipeline> };
const load = pipeline as unknown as (task: string, model: string, options: object) => Promise<TextClassificationPipeline>;
const model = () => (g.emotionModel ??= load('text-classification', MODEL, { dtype: 'q8', device: 'cpu' }).catch(error => {
  g.emotionModel = undefined;   // let the next request retry a failed download
  throw error;
}));

// A letter can carry more than one feeling: every feeling with at least this share of the
// blended score is kept (the top one is always kept). 0.25 = a quarter of the letter's emotion.
export const MIN_SHARE = 0.25;

const empty = () => Object.fromEntries(TREE_FEELINGS.map(f => [f, 0])) as Record<string, number>;
const top = (s: Record<string, number>) => Object.entries(s).sort((a, b) => b[1] - a[1])[0];

/** Shares of the 4 feelings in the letter's words (sum to 1), plus the top raw labels. */
// Split a letter into sentences (and "…, but …" halves) so one strong sentence can't drown out the others.
const MAX_PARTS = 16;
export function letterParts(text: string) {
  const parts = text.slice(0, 1500).split(/(?<=[.!?\u3002\uff01\uff1f])\s+|\n+|;\s*|,?\s+but\s+/i)
    .map(p => p.trim()).filter(p => p.replace(/[^\p{L}]/gu, '').length >= 3);
  return parts.length ? parts.slice(0, MAX_PARTS) : [text.slice(0, 1500)];
}

/** Shares of the 4 feelings in the letter's words (sum to 1), plus the top raw labels.
 *  Each sentence is read on its own; its feeling scores are added up as they are, so emotional
 *  sentences count more than plain ones ("Merry Christmas everyone." adds almost nothing). */
export async function wordFeelings(text: string) {
  const classify = await model();
  const s = empty();
  const raw: Record<string, number> = {};
  for (const part of letterParts(text)) {
    const out = await classify(part, { top_k: 28 });
    const labels = (Array.isArray(out[0]) ? out[0] : out) as { label: string; score: number }[];
    for (const { label, score } of labels) {
      if (WORD_FEELING[label]) s[WORD_FEELING[label]] += score;
      raw[label] = Math.max(raw[label] ?? 0, score);
    }
  }
  const sum = Object.values(s).reduce((a, b) => a + b, 0) || 1;
  for (const k in s) s[k] /= sum;
  const top = Object.entries(raw).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { scores: s, raw: top.map(([label, score]) => ({ label, score: Math.round(score * 100) / 100 })) };
}

/** Shares of the 4 feelings across the photo's faces (one vote per face). */
export function faceFeelings(expressions: string[] = []) {
  const s = empty(); let n = 0;
  for (const e of expressions) { const f = EXPRESSION_FEELING[e]; if (f) { s[f]++; n++; } }
  if (n) for (const k in s) s[k] /= n;
  return n ? s : null;
}

/** The letter's feelings: the top one (`feeling`) plus every other with ≥ MIN_SHARE (`feelings`, strongest first). */
export async function letterFeeling(text: string, faceExpressions: string[] = []) {
  const faces = faceFeelings(faceExpressions);
  let words: Record<string, number> | null = null;
  try { words = (await wordFeelings(text)).scores; }
  catch (error) { console.error('letter feeling: word model failed', error); }
  const s = empty();
  for (const k in s) s[k] = words && faces ? words[k] * 0.7 + faces[k] * 0.3 : (words ?? faces ?? s)[k];
  const [feeling, score] = top(s);
  // If neither the words nor the photo could be read, fall back to a gentle default.
  const main = score > 0 ? feeling : 'joy';
  const feelings = score > 0 ? Object.entries(s).filter(([k, v]) => k === feeling || v >= MIN_SHARE).sort((a, b) => b[1] - a[1]).map(([k]) => k) : [main];
  return { feeling: main, feelings, scores: s, from: words && faces ? 'words+photo' : words ? 'words' : faces ? 'photo' : 'default' };
}
