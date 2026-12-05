import type { Letter } from '../app/lib/data.ts';

export type StoredJson = { value: unknown; etag: string };
export interface JsonStorage {
  read(path: string): Promise<StoredJson | null>;
  write(path: string, value: unknown, etag?: string): Promise<void>;
}
const RECENT_INDEX = 'indexes/recent-letters-v1.json';
const RECENT_LIMIT = 300;

/** Each letter is immutable. The recent index uses conditional writes so concurrent
 * submissions cannot overwrite each other. A retry also repairs a partial index write. */
export function createLetterStore(storage: JsonStorage) {
  async function recent() {
    const index = await storage.read(RECENT_INDEX);
    if (!index) return [];
    if (!Array.isArray(index.value)) throw new Error('Invalid letter index');
    return index.value as Letter[];
  }

  async function save(input: Letter) {
    const path = `letters/${input.id}.json`;
    const existing = await storage.read(path);
    let letter = existing ? existing.value as Letter : input;
    if (!existing) {
      try { await storage.write(path, letter); }
      catch (error) {
        // Another request with this UUID may have won the create-only write.
        const winner = await storage.read(path);
        if (!winner) throw error;
        letter = winner.value as Letter;
      }
    }

    for (let attempt = 0; attempt < 12; attempt++) {
      const index = await storage.read(RECENT_INDEX);
      if (index && !Array.isArray(index.value)) throw new Error('Invalid letter index');
      const records = (index?.value ?? []) as Letter[];
      if (records.some(record => record.id === letter.id)) return letter;
      const next = [letter, ...records].sort((a, b) => b.createdAt - a.createdAt).slice(0, RECENT_LIMIT);
      try {
        await storage.write(RECENT_INDEX, next, index?.etag);
        return letter;
      } catch (error) {
        // Retry only an observed concurrent change, not an unrelated storage failure.
        const current = await storage.read(RECENT_INDEX);
        if (current?.etag === index?.etag) throw error;
        await new Promise(resolve => setTimeout(resolve, 10 + Math.random() * Math.min(250, 15 * 2 ** attempt)));
      }
    }
    throw new Error('The post office is busy. Please retry the same letter.');
  }
  return { recent, save };
}
