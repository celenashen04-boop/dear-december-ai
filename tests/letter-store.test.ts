import test from 'node:test';
import assert from 'node:assert/strict';
import { createLetterStore, type JsonStorage, type StoredJson } from '../db/letter-store.ts';
import type { Letter } from '../app/lib/data.ts';

function memoryStorage() {
  const records = new Map<string, StoredJson>();
  let revision = 0;
  let failIndexOnce = false;
  const storage: JsonStorage = {
    async read(path) { return structuredClone(records.get(path) ?? null); },
    async write(path, value, etag) {
      if (failIndexOnce && path.startsWith('indexes/')) { failIndexOnce = false; throw new Error('Temporary outage'); }
      if (records.get(path)?.etag !== etag) throw new Error('Concurrent write');
      records.set(path, { value: structuredClone(value), etag: String(++revision) });
    },
  };
  return { storage, failNextIndex: () => { failIndexOnce = true; } };
}
function letter(id: string, createdAt = Date.now()): Letter {
  return { id, createdAt, body: 'A little warmth for someone far away.', emotion: 'hopeful', sticker: 'star', cityId: 'taipei' };
}
test('concurrent letters all appear and immutable records keep duplicate retries idempotent', async () => {
  const { storage } = memoryStorage();
  const store = createLetterStore(storage);
  await Promise.all(Array.from({ length: 6 }, (_, i) => store.save(letter(String(i), i))));
  await Promise.all([store.save(letter('2', 99)), store.save(letter('2', 999))]);
  const result = await store.recent();
  assert.equal(result.length, 6);
  assert.deepEqual(result.map(item => item.createdAt), [5,4,3,2,1,0]);
});
test('retry repairs an index write failure without replacing or duplicating the letter', async () => {
  const memory = memoryStorage(); const store = createLetterStore(memory.storage);
  memory.failNextIndex();
  await assert.rejects(store.save(letter('retry', 1)), /Temporary outage/);
  await store.save(letter('retry', 2));
  assert.deepEqual((await store.recent()).map(item => [item.id, item.createdAt]), [['retry', 1]]);
});
test('the recent window is bounded while canonical letters remain stored', async () => {
  const { storage } = memoryStorage(); const store = createLetterStore(storage);
  for (let i = 0; i < 302; i++) await store.save(letter(String(i), i));
  const recent = await store.recent();
  assert.equal(recent.length, 300);
  assert.equal(recent[0].id, '301');
  assert.equal(recent.at(-1)?.id, '2');
  assert.ok(await storage.read('letters/0.json'));
});
