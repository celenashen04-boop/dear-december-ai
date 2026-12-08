// The tree's 4 coloured feelings (the 4 LED ornaments) and how photo faces map to them.
// Shared by /api/face-emotion (reading photos), /api/tree (the ESP32 feed) and the site.
// Yellow combines gratitude and surprise in words, and surprise in faces.
// Keep the wire/API key "surprise" for compatibility with the ESP32.
//   joy      red      happy faces
//   sadness  blue     sad and fearful faces
//   anger    green     angry and disgusted faces
//   surprise yellow   surprised faces
// Neutral faces count for nothing.
export const EXPRESSION_FEELING: Record<string, string> = {
  happy: 'joy',
  sad: 'sadness', fear: 'sadness',
  angry: 'anger', disgust: 'anger',
  surprise: 'surprise',
};
// GoEmotions label -> tree feeling. neutral and desire (wanting, which can be happy or longing) count for nothing.
export const WORD_FEELING: Record<string, string> = {
  joy: 'joy', amusement: 'joy', excitement: 'joy', pride: 'joy', love: 'joy',
  admiration: 'joy', relief: 'joy', approval: 'joy', caring: 'joy', optimism: 'joy',
  sadness: 'sadness', grief: 'sadness', disappointment: 'sadness', remorse: 'sadness',
  fear: 'sadness', nervousness: 'sadness', embarrassment: 'sadness',
  anger: 'anger', annoyance: 'anger', disgust: 'anger', disapproval: 'anger',
  gratitude: 'surprise', surprise: 'surprise', realization: 'surprise', curiosity: 'surprise', confusion: 'surprise',
};

export const TREE_FEELINGS = ['joy', 'sadness', 'anger', 'surprise'] as const;
/** Display labels for combined letter/tree channels; facial labels stay separate. */
export const TREE_LABELS: Record<string, string> = { joy: 'Joy', sadness: 'Sadness', anger: 'Anger', surprise: 'Grateful / surprised' };
/** Feelings that light the top orb white when they are over half of the votes. */
export const WARM_FEELINGS = ['joy', 'surprise'] as const;
/** Letters saved before the 4 changed: count them as the nearest current feeling ('' = not counted). */
export const LEGACY_FEELING: Record<string, string> = {
  joyful: 'joy', grateful: 'surprise', tender: 'joy', hopeful: 'joy',
  sad: 'sadness', homesick: 'sadness', mixed: '',
};
export const treeFeeling = (id: string) => (id in LEGACY_FEELING ? LEGACY_FEELING[id] : id) || null;

/** The feeling most faces in a photo share (ties go to the first face's feeling). */
export function photoFeeling(expressions: string[] = []): string | null {
  const votes: Record<string, number> = {};
  for (const e of expressions) { const f = EXPRESSION_FEELING[e]; if (f) votes[f] = (votes[f] ?? 0) + 1; }
  let best: string | null = null;
  for (const e of expressions) { const f = EXPRESSION_FEELING[e]; if (f && (!best || votes[f] > votes[best])) best = f; }
  return best;
}

/** A letter's tree feelings. Newer letters list several in `feelings`; older ones have only `emotion`. */
export function letterFeelings(l: { emotion: string; feelings?: string[] }): string[] {
  const list = (l.feelings?.length ? l.feelings : [l.emotion]).map(id => treeFeeling(id) ?? '');
  return [...new Set(list)].filter(f => (TREE_FEELINGS as readonly string[]).includes(f));
}

/** Feelings to show for a letter (falls back to its stored emotion, e.g. an old "mixed" letter). */
export const shownFeelings = (l: { emotion: string; feelings?: string[] }) => { const f = letterFeelings(l); return f.length ? f : [l.emotion]; };

/** Tree votes for a list of letters (newest first), the same way /api/tree counts them:
 *  the latest 24 letters each give 1 vote to every feeling they carry, plus 1 for their photo's feeling. */
export function treeVotes(letters: { emotion: string; feelings?: string[]; photo?: boolean; faces?: string[] }[]) {
  const counts: Record<string, number> = Object.fromEntries(TREE_FEELINGS.map(f => [f, 0]));
  for (const l of letters.slice(0, 24)) {
    const photo = l.photo ? photoFeeling(l.faces) : null;
    for (const f of letterFeelings(l)) counts[f]++;
    if (photo && photo in counts) counts[photo]++;
  }
  return votesFromCounts(counts);
}

export function votesFromCounts(counts: Record<string, number>) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const warm = WARM_FEELINGS.reduce((a, f) => a + counts[f], 0);
  return { counts, total, topWhite: total > 0 && warm / total > 0.5 };
}
