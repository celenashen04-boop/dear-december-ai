import type { JsonStorage } from './letter-store.ts';
import { TREE_FEELINGS } from '../app/lib/feelings.ts';
export type Counts = Record<string, number>;
export type Simulation = { counts: Counts | null; revision: number };
const PATH = 'controls/tree-simulation-v1.json';
export class SimulationConflict extends Error {}
export function validCounts(value: unknown): value is Counts {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const c = value as Counts;
  return Object.keys(c).length === 4 && TREE_FEELINGS.every(f => Number.isInteger(c[f]) && c[f] >= 0 && c[f] <= 100);
}
export function createSimulationStore(storage: JsonStorage) {
  async function read(): Promise<Simulation> {
    const row = await storage.read(PATH);
    return row ? row.value as Simulation : { counts: null, revision: 0 };
  }
  async function set(counts: Counts | null, revision: number): Promise<Simulation> {
    if (counts !== null && !validCounts(counts)) throw new Error('Invalid emotion counts');
    const row = await storage.read(PATH);
    const current = row ? row.value as Simulation : { counts: null, revision: 0 };
    if (current.revision !== revision) throw new SimulationConflict('The tree was changed by another visitor.');
    const next = { counts, revision: current.revision + 1 };
    try { await storage.write(PATH, next, row?.etag); }
    catch (error) {
      if ((await read()).revision !== current.revision) throw new SimulationConflict('The tree was changed by another visitor.');
      throw error;
    }
    return next;
  }
  return { read, set };
}
