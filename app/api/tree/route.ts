import { letterStore, simulationStore } from '@/db';
import { emotions } from '@/app/lib/data';
import { letterFeelings, photoFeeling, treeFeeling, treeVotes, votesFromCounts } from '@/app/lib/feelings';
import { createHash, timingSafeEqual } from 'node:crypto';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/* Feed for the ESP32 tree. Read-only.
 * API key: when the TREE_API_KEY environment variable is set, every request must send it
 * in an `x-api-key` header (or `?key=` in the URL). Without it the reply is 401.
 * Set TREE_API_KEY in .env.local (local) and in the Vercel project's Environment Variables (deployed).
 * Each of the latest 24 letters is one ornament. A letter counts toward the tree with:
 *   - 1 vote for each feeling it carries (read from its words + photo when it was sent; a letter can have several), and
 *   - its photo's feeling (what most faces in the photo look like), if it has a photo with faces.
 * `counts` adds those votes up for the 4 LED feelings: joy (red), sadness (green), anger (blue), surprise (yellow).
 * `topWhite` is true when joy + surprise are more than half of the votes. */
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
    const ornaments = rows.map((l, index) => {
      const feeling = treeFeeling(l.emotion);   // older letters (joyful, homesick, ...) count as the nearest of the 4
      const emotion = emotions.find(e => e.id === (feeling ?? l.emotion))!;
      const photo = l.photo ? photoFeeling(l.faces) : null;
      return { id: l.id, ornament: index, feeling, feelings: letterFeelings(l), photoFeeling: photo, color: emotion.color, pattern: emotion.pattern };
    });
    const simulation = await simulationStore.read();
    const { counts, total, topWhite } = simulation.counts ? votesFromCounts(simulation.counts) : treeVotes(rows);   // same counting as the home page tree
    return Response.json({ updatedAt: new Date().toISOString(), counts, total, topWhite, mode: simulation.counts ? 'simulation' : 'live', ornaments },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch { return Response.json({ error: 'Tree data temporarily unavailable' }, { status: 503 }); }
}
