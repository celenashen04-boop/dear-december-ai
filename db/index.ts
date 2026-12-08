import { get, put } from '@vercel/blob';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createSimulationStore } from './simulation-store';
import { createLetterStore, type JsonStorage } from './letter-store';

const tag = (text: string) => createHash('sha1').update(text).digest('hex');

// Older deployments: private Vercel Blob storage (needs BLOB_READ_WRITE_TOKEN).
const blobStorage: JsonStorage = {
  async read(path) {
    // Ask for the file uncompressed: a gzipped reply (files over ~1 KB) comes with a weak W/"…" ETag,
    // and a conditional write with a weak ETag always fails with "Precondition failed: ETag mismatch".
    const result = await get(path, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } });
    if (!result) return null;
    if (result.statusCode !== 200) throw new Error('Unable to read letter storage');
    return { value: await new Response(result.stream).json(), etag: result.blob.etag.replace(/^W\//, '') };
  },
  async write(path, value, etag) {
    await put(path, JSON.stringify(value), {
      access: 'private',
      addRandomSuffix: false,
      contentType: 'application/json',
      ...(etag ? { ifMatch: etag, allowOverwrite: true } : { allowOverwrite: false }),
    });
  },
};

// Deployed (preferred): Upstash Redis over its REST API (free tier: 500k commands/month).
// Vercel's Upstash integration sets KV_REST_API_URL / KV_REST_API_TOKEN; Upstash's own names also work.
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
async function redis(command: string[]) {
  const response = await fetch(REDIS_URL!, {
    method: 'POST', cache: 'no-store',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  const data = await response.json().catch(() => ({})) as { result?: unknown; error?: string };
  if (!response.ok || data.error) throw new Error(`Redis: ${data.error ?? response.status}`);
  return data.result;
}
// Same rules as Blob, done atomically inside Redis: no etag = create-only; an etag must match
// the SHA-1 of the stored text (the etag `read` hands out), or nothing is written.
const CONDITIONAL_SET = `local cur = redis.call('GET', KEYS[1])
if ARGV[2] == '' then if cur then return 0 end
elseif (not cur) or redis.sha1hex(cur) ~= ARGV[2] then return 0 end
redis.call('SET', KEYS[1], ARGV[1])
return 1`;
const redisStorage: JsonStorage = {
  async read(path) {
    const text = await redis(['GET', path]);
    if (typeof text !== 'string') return null;
    return { value: JSON.parse(text), etag: tag(text) };
  },
  async write(path, value, etag) {
    if (await redis(['EVAL', CONDITIONAL_SET, '1', path, JSON.stringify(value), etag ?? '']) !== 1)
      throw new Error('Storage changed; retry');
  },
};

// Local prototype: plain JSON files in ./.local-data, with the same
// create-only and etag-match rules the Blob store enforces.
const LOCAL_ROOT = join(process.cwd(), '.local-data');
const fileStorage: JsonStorage = {
  async read(path) {
    try {
      const text = await readFile(join(LOCAL_ROOT, path), 'utf8');
      return { value: JSON.parse(text), etag: tag(text) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  },
  async write(path, value, etag) {
    const current = await fileStorage.read(path);
    if (etag ? current?.etag !== etag : current) throw new Error('Storage changed; retry');
    const file = join(LOCAL_ROOT, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(value));
  },
};

const storage = REDIS_URL && REDIS_TOKEN ? redisStorage : process.env.BLOB_READ_WRITE_TOKEN ? blobStorage : fileStorage;

// The tree polls the feed every few seconds, so keep the two hot reads in memory for a short time
// (each warm server instance asks storage at most once per CACHE_MS). Writes in this instance clear it.
const CACHE_MS = 15_000;
function cached<T>(load: () => Promise<T>) {
  let hit: { at: number; value: Promise<T> } | null = null;
  const read = () => {
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const value = load();
    hit = { at: Date.now(), value };
    value.catch(() => { if (hit?.value === value) hit = null; });   // never keep a failure
    return value;
  };
  return { read, forget: () => { hit = null; } };
}
const simulations = createSimulationStore(storage);
const simulationCache = cached(simulations.read);
export const simulationStore = {
  read: simulationCache.read,
  async set(...args: Parameters<typeof simulations.set>) {
    try { return await simulations.set(...args); } finally { simulationCache.forget(); }
  },
};
const letters = createLetterStore(storage);
const recentCache = cached(letters.recent);
export const letterStore = {
  recent: recentCache.read,
  async save(...args: Parameters<typeof letters.save>) {
    try { return await letters.save(...args); } finally { recentCache.forget(); }
  },
};

// Optional photo/postcard for a letter, kept apart from the letter index so the index stays small.
export const photoStore = {
  async save(id: string, dataUrl: string) {
    try { await storage.write(`photos/${id}.json`, { dataUrl }); }
    catch (error) { if (!(await storage.read(`photos/${id}.json`))) throw error; }   // create-only: a retry keeps the first photo
  },
  async read(id: string) {
    const found = await storage.read(`photos/${id}.json`);
    return (found?.value as { dataUrl?: string } | undefined)?.dataUrl ?? null;
  },
};
