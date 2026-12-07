// Server only. Reads a letter's general feeling as one of the tree's 4 LED feelings.
// Used when a letter is sent (/api/letters) and by /api/emotion for testing.
//
// Words: SamLowe/roberta-base-go_emotions (ONNX, runs on this computer, no API key).
//   GoEmotions = 58k Reddit comments hand-labelled with 27 emotions + neutral.
//   The first call downloads the model (~125 MB) into .model-cache.
// Photo: the expressions of the faces in the attached photo (see /api/face-emotion).
// Final feeling: 70% words + 30% faces; words only if there is no photo with faces.
import { env, pipeline, type TextClassificationPipeline } from '@huggingface/transformers';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { EXPRESSION_FEELING, TREE_FEELINGS } from './feelings';

// Deployed functions have a read-only project folder; only the temporary cache is writable.
env.cacheDir = process.env.VERCEL ? join(tmpdir(), 'dear-december-models') : join(process.cwd(), '.model-cache');
const MODEL = 'SamLowe/roberta-base-go_emotions-onnx';

// GoEmotions label -> tree feeling. neutral, confusion and realization carry no feeling.
// desire is split: in December letters, wishing is as often longing ("I wish I was home") as hoping.
const WORD_FEELING: Record<string, string> = {
  joy: 'joyful', amusement: 'joyful', excitement: 'joyful', pride: 'joyful', love: 'joyful',
  gratitude: 'grateful', admiration: 'grateful', relief: 'grateful', approval: 'grateful', caring: 'grateful',
  optimism: 'hopeful', curiosity: 'hopeful', surprise: 'hopeful',
  sadness: 'homesick', grief: 'homesick', disappointment: 'homesick', remorse: 'homesick', nervousness: 'homesick',
  fear: 'homesick', embarrassment: 'homesick', anger: 'homesick', annoyance: 'homesick', disapproval: 'homesick', disgust: 'homesick',
};

const g = globalThis as unknown as { emotionModel?: Promise<TextClassificationPipeline> };
const load = pipeline as unknown as (task: string, model: string, options: object) => Promise<TextClassificationPipeline>;
const model = () => (g.emotionModel ??= load('text-classification', MODEL, { dtype: 'q8', device: 'cpu' }).catch(error => {
  g.emotionModel = undefined;   // let the next request retry a failed download
  throw error;
}));

const empty = () => Object.fromEntries(TREE_FEELINGS.map(f => [f, 0])) as Record<string, number>;
const top = (s: Record<string, number>) => Object.entries(s).sort((a, b) => b[1] - a[1])[0];

/** Shares of the 4 feelings in the letter's words (sum to 1), plus the top raw labels. */
export async function wordFeelings(text: string) {
  const out = await (await model())(text.slice(0, 1500), { top_k: 28 });
  const labels = (Array.isArray(out[0]) ? out[0] : out) as { label: string; score: number }[];
  const s = empty();
  for (const { label, score } of labels) {
    if (label === 'desire') { s.hopeful += score / 2; s.homesick += score / 2; }
    else if (WORD_FEELING[label]) s[WORD_FEELING[label]] += score;
  }
  const sum = Object.values(s).reduce((a, b) => a + b, 0) || 1;
  for (const k in s) s[k] /= sum;
  return { scores: s, raw: labels.slice(0, 5).map(l => ({ label: l.label, score: Math.round(l.score * 100) / 100 })) };
}

/** Shares of the 4 feelings across the photo's faces (one vote per face). */
export function faceFeelings(expressions: string[] = []) {
  const s = empty(); let n = 0;
  for (const e of expressions) { const f = EXPRESSION_FEELING[e]; if (f) { s[f]++; n++; } }
  if (n) for (const k in s) s[k] /= n;
  return n ? s : null;
}

/** The letter's general feeling: one of joyful, grateful, homesick, hopeful. */
export async function letterFeeling(text: string, faceExpressions: string[] = []) {
  const faces = faceFeelings(faceExpressions);
  let words: Record<string, number> | null = null;
  try { words = (await wordFeelings(text)).scores; }
  catch (error) { console.error('letter feeling: word model failed', error); }
  const s = empty();
  for (const k in s) s[k] = words && faces ? words[k] * 0.7 + faces[k] * 0.3 : (words ?? faces ?? s)[k];
  const [feeling, score] = top(s);
  // If neither the words nor the photo could be read, fall back to a gentle default.
  return { feeling: score > 0 ? feeling : 'hopeful', scores: s, from: words && faces ? 'words+photo' : words ? 'words' : faces ? 'photo' : 'default' };
}
