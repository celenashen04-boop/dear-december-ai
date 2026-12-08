import test from 'node:test';
import assert from 'node:assert/strict';
import { votesFromCounts } from '../app/lib/feelings.ts';
import { createSimulationStore, SimulationConflict, validCounts } from '../db/simulation-store.ts';
import type { StoredJson, JsonStorage } from '../db/letter-store.ts';
const counts = { joy: 30, sadness: 30, anger: 10, surprise: 30 };
test('red plus yellow must be strictly above half, including empty and yellow-only cases', () => {
  assert.equal(votesFromCounts(counts).topWhite, true);
  assert.equal(votesFromCounts({joy:25,surprise:25,sadness:50,anger:0}).topWhite, false);
  assert.equal(votesFromCounts({joy:0,surprise:1,sadness:0,anger:0}).topWhite, true);
  assert.equal(votesFromCounts({joy:0,surprise:0,sadness:0,anger:0}).topWhite, false);
});
test('simulation persists across instances; reset clears override and stale writes cannot resurrect it', async () => {
  let row: StoredJson | null = null;
  const storage: JsonStorage = {
    async read() { return row && structuredClone(row); },
    async write(_path, value, etag) {
      if (row ? row.etag !== etag : etag !== undefined) throw Error('Conflict');
      row = { value: structuredClone(value), etag: String(Number(row?.etag ?? 0) + 1) };
    }
  };
  const a = createSimulationStore(storage), b = createSimulationStore(storage);
  assert.deepEqual(await a.read(), {counts:null,revision:0});
  await a.set(counts, 0);
  assert.deepEqual((await b.read()).counts, counts);
  await b.set(null, 1);
  await assert.rejects(a.set(counts, 1), SimulationConflict);
  assert.deepEqual(await a.read(), {counts:null,revision:2});
  const results = await Promise.allSettled([a.set(counts,2),b.set({...counts,joy:70},2)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
});
test('only bounded whole-number counts are accepted', () => {
  assert.equal(validCounts(counts),true);
  for(const value of [null,[],{}, {...counts,joy:-1}, {...counts,joy:101}, {...counts,joy:1.5}, {...counts,joy:'1'}, {...counts,extra:1}])
    assert.equal(validCounts(value), false);
});
