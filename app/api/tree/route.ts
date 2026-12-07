import { letterStore } from '@/db';
import { emotions } from '@/app/lib/data';
import { photoFeeling, treeFeeling, TREE_FEELINGS, WARM_FEELINGS } from '@/app/lib/feelings';
import { createHash, timingSafeEqual } from 'node:crypto';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/* Feed for the ESP32 tree. Read-only.
 * API key: when the TREE_API_KEY environment variable is set, every request must send it
 * in an `x-api-key` header (or `?key=` in the URL). Without it the reply is 401.
 * Set TREE_API_KEY in .env.local (local) and in the Vercel project's Environment Variables (deployed).
 * Each of the latest 24 letters is one ornament. A letter counts twice toward the tree:
 *   - its feeling (read from the letter's words + photo when it was sent), and
 *   - its photo's feeling (what most faces in the photo look like), if it has a photo with faces.
 * `counts` adds those votes up for the 4 LED feelings: joy (red), sadness (green), anger (blue), surprise (yellow).
 * `topWhite` is true when joy is more than half of the votes. */
function keyOk(request: Request) {
  const expected = process.env.TREE_API_KEY;
  if (!expected) return true;   // no key configured: open (local testing only)
  const sent = request.headers.get('x-api-key') ?? new URL(request.url).searchParams.get('key') ?? '';
  // Compare hashes in constant time so the key can't be guessed letter by letter.
  const h = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(h(sent), h(expected));
}

export async function GET(request: Request) {
  if (!keyOk(request)) return Response.json({ error: 'Missing or wrong API key. Send it in the x-api-key header.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  try {
    const rows = (await letterStore.recent()).slice(0, 24);
    const counts: Record<string, number> = Object.fromEntries(TREE_FEELINGS.map(f => [f, 0]));
    const ornaments = rows.map((l, index) => {
      const feeling = treeFeeling(l.emotion);   // older letters (joyful, homesick, ...) count as the nearest of the 4
      const emotion = emotions.find(e => e.id === (feeling ?? l.emotion))!;
      const photo = l.photo ? photoFeeling(l.faces) : null;
      if (feeling && feeling in counts) counts[feeling]++;
      if (photo && photo in counts) counts[photo]++;
      return { id: l.id, ornament: index, feeling, photoFeeling: photo, color: emotion.color, pattern: emotion.pattern };
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const warm = WARM_FEELINGS.reduce((a, f) => a + counts[f], 0);   // joy
    return Response.json({ updatedAt: new Date().toISOString(), counts, total, topWhite: total > 0 && warm / total > 0.5, ornaments },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch { return Response.json({ error: 'Tree data temporarily unavailable' }, { status: 503 }); }
}
