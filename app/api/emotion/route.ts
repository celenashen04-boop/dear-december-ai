import { letterFeeling, wordFeelings } from '@/app/lib/letter-feeling';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/* Test endpoint: POST {text, faces?: string[]} -> the feeling the tree would get.
 * Letters no longer call this; /api/letters reads the feeling itself when a letter is sent. */
export async function POST(request: Request) {
  let text = '', faces: string[] = [];
  try { const d = await request.json(); text = String(d.text ?? '').trim(); if (Array.isArray(d.faces)) faces = d.faces.map(String); } catch {}
  if (text.length < 10) return Response.json({ error: 'Write a little more first.' }, { status: 400 });
  try {
    const [result, words] = await Promise.all([letterFeeling(text, faces), wordFeelings(text)]);
    const round = (s: Record<string, number>) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v * 100) / 100]));
    return Response.json({ feeling: result.feeling, feelings: result.feelings, from: result.from, scores: round(result.scores), raw: words.raw }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('emotion model error', error);
    return Response.json({ error: 'December could not read the feeling right now.' }, { status: 503 });
  }
}
