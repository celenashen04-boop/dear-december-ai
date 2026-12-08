'use client';
import type { CSSProperties } from 'react';
import { TREE_FEELINGS, TREE_LABELS } from '../lib/feelings';
import { feelingColor } from './TreeLights';
import type { useTreeSimulation } from '../hooks/useTreeSimulation';
export default function EmotionSimulator({ tree }: { tree: ReturnType<typeof useTreeSimulation> }) {
  return <aside className="emotion-simulator" aria-label="Simulate tree emotions">
    <span className="tiny-label">A LITTLE WHAT IF</span>
    <h2>Change the feeling.</h2>
    <p>Slide the counts. Watch our little tree respond.</p>
    <span className={`simulation-badge ${tree.simulated ? 'is-simulating' : ''}`}>{tree.simulated ? 'Simulation · shared tree' : 'Live · real emotions'}</span>
    <fieldset disabled={!tree.ready}><legend className="sr-only">Emotion counts</legend>
      {TREE_FEELINGS.map(f => <label className="emotion-slider" key={f} style={{ '--slider-color': feelingColor(f) } as CSSProperties}>
        <span><i aria-hidden="true"/>{TREE_LABELS[f]}<output>{tree.votes.counts[f]}</output></span>
        <input type="range" min="0" max={Math.max(100, tree.votes.counts[f])} step="1" value={tree.votes.counts[f]} aria-label={`${TREE_LABELS[f]} count`}
          onChange={e => tree.change(Object.fromEntries(TREE_FEELINGS.map(key => [key, key === f ? Number(e.target.value) : Math.min(100, tree.votes.counts[key])])))} />
      </label>)}
    </fieldset>
    <button className="simulation-reset" disabled={!tree.ready || !tree.simulated} onClick={() => tree.change(null)}>↻ Back to live</button>
    <p className="simulation-help">For everyone, including the physical tree. Letters stay safe. Simulation stays on until “Back to live.”</p>
    <p className={`simulation-status ${tree.error ? 'has-error' : ''}`} role="status">{tree.status}</p>
  </aside>;
}
