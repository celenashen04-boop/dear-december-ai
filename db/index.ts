import { get, put } from '@vercel/blob';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createSimulationStore } from './simulation-store';
import { createLetterStore, type JsonStorage } from './letter-store';

// Deployed: private Vercel Blob storage (needs BLOB_READ_WRITE_TOKEN).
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

// Local prototype: plain JSON files in ./.local-data, with the same
// create-only and etag-match rules the Blob store enforces.
const LOCAL_ROOT = join(process.cwd(), '.local-data');
const tag = (text: string) => createHash('sha1').update(text).digest('hex');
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

const storage = process.env.BLOB_READ_WRITE_TOKEN ? blobStorage : fileStorage;
export const simulationStore = createSimulationStore(storage);
export const letterStore = createLetterStore(storage);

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
