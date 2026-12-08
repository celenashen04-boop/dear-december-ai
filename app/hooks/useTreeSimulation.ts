'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { votesFromCounts } from '../lib/feelings';
import type { Counts } from '../../db/simulation-store';
type Snapshot = {
  counts: Counts | null; revision: number;
  live: ReturnType<typeof votesFromCounts>; effective: ReturnType<typeof votesFromCounts>;
};
export function useTreeSimulation() {
  const [state, setState] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState<{ counts: Counts | null } | null>(null);
  const [status, setStatus] = useState('Connecting to the tree…');
  const [error, setError] = useState(false);
  const current = useRef<Snapshot | null>(null);
  const queued = useRef<{ counts: Counts | null } | null>(null);
  const saving = useRef(false);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useCallback(async () => {
    const version = generation.current;
    const r = await fetch('/api/tree/simulation', { cache: 'no-store' });
    if (!r.ok) throw Error('Could not reach the tree.');
    const next: Snapshot = await r.json();
    if (version === generation.current && !saving.current && !queued.current) {
      current.current = next; setState(next);
      setStatus(previous => previous === 'Connecting to the tree…' || previous === 'Could not reach the tree. Reconnecting…' || previous === 'Showing real emotions.' || previous === 'Simulation shared with the tree.' ? (next.counts ? 'Simulation shared with the tree.' : 'Showing real emotions.') : previous);
    }
  }, []);
  useEffect(() => {
    const poll = () => { if (!saving.current && !queued.current) void refresh().catch(() => { setError(true); setStatus('Could not reach the tree. Reconnecting…'); }); };
    poll(); const interval = setInterval(poll, 3000);
    return () => clearInterval(interval);
  }, [refresh]);
  const flush = useCallback(async () => {
    if (saving.current || !current.current) return;
    saving.current = true;
    try {
      while (queued.current) {
        const next = queued.current; queued.current = null;
        const r: Response = await fetch('/api/tree/simulation', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ counts: next.counts, revision: current.current!.revision }) });
        const data: Snapshot & {error?: string} = await r.json();
        if (!r.ok) throw Error(data.error || 'Could not save the simulation.');
        current.current = data; setState(data);
      }
      setDraft(null); setStatus(current.current!.counts ? 'Simulation shared with the tree.' : 'Showing real emotions.'); setError(false);
    } catch (e) {
      queued.current = null; setDraft(null);
      setError(true); setStatus(e instanceof Error ? e.message : 'Could not save the simulation.');
      // Reconcile with the server; do not silently replay stale edits over another visitor.
      try { const r = await fetch('/api/tree/simulation', { cache: 'no-store' }); if (r.ok) { const data = await r.json(); current.current = data; setState(data); } } catch {}
    } finally { saving.current = false; }
  }, []);
  function change(counts: Counts | null) {
    if (!current.current) return;
    generation.current++; queued.current = { counts }; setDraft({ counts }); setError(false); setStatus('Sharing with the tree…');
    if (timer.current) clearTimeout(timer.current);
    if (counts === null) void flush();
    else timer.current = setTimeout(() => void flush(), 250);
  }
  const counts = draft ? draft.counts : state?.counts ?? null;
  const votes = counts ? votesFromCounts(counts) : state?.live ?? votesFromCounts({joy:0,sadness:0,anger:0,surprise:0});
  return { votes, simulated: counts !== null, ready: !!state, change, status, error };
}
