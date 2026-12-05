import { letterStore } from '@/db';
import { emotions } from '@/app/lib/data';
import { photoFeeling, TREE_FEELINGS } from '@/app/lib/feelings';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/* Feed for the ESP32 tree. Public, read-only, no API key.
 * Each of the latest 24 letters is one ornament. A letter counts twice toward the tree:
 *   - its feeling (what the writer chose, suggested from their words + photo), and
 *   - its photo's feeling (what most faces in the photo look like), if it has a photo with faces.
 * `counts` adds those votes up for the 4 coloured feelings; `tender` and `mixed` letters are not one of the 4 LEDs. */
export async function GET() {
  try {
    const rows = (await letterStore.recent()).slice(0, 24);
    const counts: Record<string, number> = Object.fromEntries(TREE_FEELINGS.map(f => [f, 0]));
    const ornaments = rows.map((l, index) => {
      const emotion = emotions.find(e => e.id === l.emotion)!;
      const photo = l.photo ? photoFeeling(l.faces) : null;
      if (l.emotion in counts) counts[l.emotion]++;
      if (photo && photo in counts) counts[photo]++;
      return { id: l.id, ornament: index, feeling: l.emotion, photoFeeling: photo, color: emotion.color, pattern: emotion.pattern };
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const warm = counts.joyful + counts.grateful + counts.hopeful;
    return Response.json({ updatedAt: new Date().toISOString(), counts, total, topWhite: total > 0 && warm / total > 0.5, ornaments },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch { return Response.json({ error: 'Tree data temporarily unavailable' }, { status: 503 }); }
}
