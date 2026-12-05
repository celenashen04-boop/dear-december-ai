// Face expression -> one of the tree's 4 coloured feelings (the 4 LED ornaments).
// Shared by /api/face-emotion (reading photos) and /api/tree (the ESP32 feed).
//   joyful   #bf7460  happy
//   hopeful  #b99543  surprise   (bright, open, looking forward)
//   grateful #7c8d68  neutral    (calm, content, at ease)
//   homesick #738eaa  sad, fear, angry, disgust   (the heavier feelings)
export const EXPRESSION_FEELING: Record<string, string> = {
  happy: 'joyful', surprise: 'hopeful', neutral: 'grateful',
  sad: 'homesick', fear: 'homesick', angry: 'homesick', disgust: 'homesick',
};
export const TREE_FEELINGS = ['joyful', 'grateful', 'homesick', 'hopeful'] as const;

/** The feeling most faces in a photo share (ties go to the first face's feeling). */
export function photoFeeling(expressions: string[] = []): string | null {
  const votes: Record<string, number> = {};
  for (const e of expressions) { const f = EXPRESSION_FEELING[e]; if (f) votes[f] = (votes[f] ?? 0) + 1; }
  let best: string | null = null;
  for (const e of expressions) { const f = EXPRESSION_FEELING[e]; if (f && (!best || votes[f] > votes[best])) best = f; }
  return best;
}
