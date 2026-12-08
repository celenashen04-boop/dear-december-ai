'use client';
/* Live monitor for GET /api/tree: the same data the ESP32 reads, polled every 15 seconds.
 * Shows each LED at the brightness the sketch would use (12 + 243 × share, out of 255),
 * the top orb, the vote counts, and the latest ornaments. The API key is kept only in this browser. */
import { useCallback, useEffect, useState } from 'react';
import { TREE_LABELS } from '../lib/feelings';
import { emotions } from '../lib/data';
import TreeLights, { pwm } from '../components/TreeLights';

type Tree = {
  mode?: 'live' | 'simulation'; updatedAt: string; total: number; topWhite: boolean;
  counts: Record<string, number>;
  ornaments: { id: string; ornament: number; feeling: string; feelings?: string[]; photoFeeling: string | null; color: string }[];
};
const LEDS = [
  { id: 'joy', pin: '32 · red' }, { id: 'sadness', pin: '13 · blue' },
  { id: 'anger', pin: '27 · green' }, { id: 'surprise', pin: '15 · yellow' },
];
const KEY_STORE = 'dear-december-tree-key';
const POLL_MS = 15000;

const label = (id: string | null) => TREE_LABELS[id ?? ''] ?? emotions.find(e => e.id === id)?.label ?? '—';
const color = (id: string | null) => emotions.find(e => e.id === id)?.color ?? '#9b8d7d';

export default function TreeMonitor() {
  const [key, setKey] = useState('');
  const [draft, setDraft] = useState('');
  const [tree, setTree] = useState<Tree | null>(null);
  const [status, setStatus] = useState<{ code: number | null; text: string; at: string }>({ code: null, text: 'Not checked yet', at: '' });
  const [showRaw, setShowRaw] = useState(false);
  const [raw, setRaw] = useState('');

  useEffect(() => { try { const k = localStorage.getItem(KEY_STORE) ?? ''; setKey(k); setDraft(k); } catch {} }, []);

  const poll = useCallback(async () => {
    const at = new Date().toLocaleTimeString();
    try {
      const r = await fetch('/api/tree', { headers: key ? { 'x-api-key': key } : {}, cache: 'no-store' });
      const text = await r.text();
      setRaw(text);
      if (r.status === 401) { setStatus({ code: 401, text: 'API key missing or wrong', at }); return; }
      if (!r.ok) { setStatus({ code: r.status, text: 'The site answered with an error', at }); return; }
      const data = JSON.parse(text) as Tree; setTree(data);
      setStatus({ code: 200, text: data.mode === 'simulation' ? 'Simulation' : 'Live', at });
    } catch { setStatus({ code: null, text: 'Could not reach the site', at }); }
  }, [key]);

  useEffect(() => { void poll(); const t = setInterval(poll, POLL_MS); return () => clearInterval(t); }, [poll]);

  function saveKey(e: React.FormEvent) {
    e.preventDefault();
    const k = draft.trim(); setKey(k);
    try { if (k) localStorage.setItem(KEY_STORE, k); else localStorage.removeItem(KEY_STORE); } catch {}
  }

  const total = tree ? Object.values(tree.counts).reduce((a, b) => a + b, 0) : 0;
  const share = (id: string) => (tree && total ? (tree.counts[id] ?? 0) / total : 0);
  const warm = tree ? ((tree.counts.joy ?? 0) + (tree.counts.surprise ?? 0)) : 0;
  const ok = status.code === 200;

  return <main className="tm">
    <header className="tm-top">
      <a href="/" className="tm-back">← Dear December</a>
      <span className={`tm-status ${ok ? 'ok' : status.code === null && status.text === 'Not checked yet' ? '' : 'bad'}`} role="status" aria-live="polite">
        <i aria-hidden="true" />{status.text}{status.code ? ` · HTTP ${status.code}` : ''}{status.at ? ` · ${status.at}` : ''}
      </span>
    </header>

    <section className="tm-hero">
      <div className="tm-copy">
        <h1>{status.code === 401 && !tree ? 'Add the API key to see the tree' : !tree ? 'Waiting for the tree feed' : total === 0 ? 'No letters yet, so the tree is resting' : tree.topWhite ? 'The tree is glowing white on top' : 'The tree is lit, the top is off'}</h1>
        <p>This page reads <code>/api/tree</code> every 15 seconds, the same feed the ESP32 reads, and shows what each light would do.</p>
        <div className="tm-figs">
          <div><b>{tree ? tree.ornaments.length : '—'}</b><span>letters in the feed (latest 24)</span></div>
          <div><b>{tree ? total : '—'}</b><span>votes (letters + photos)</span></div>
          <div><b>{tree && total ? `${Math.round(warm / total * 100)}%` : '—'}</b><span>red + yellow. Over 50% lights the top</span></div>
        </div>
      </div>

      <figure className="tm-tree" aria-label="Drawing of the tree with each ornament lit at its current brightness">
        <TreeLights counts={tree?.counts ?? {}} topWhite={!!tree?.topWhite} label="The tree with each ornament lit at its current brightness" />
        <figcaption>Brightness follows the Arduino sketch: 12 + 243 × each feeling’s share of the votes.</figcaption>
      </figure>
    </section>

    <section className="tm-grid">
      <div>
        <h2>Each light right now</h2>
        <div className="scroll"><table>
          <thead><tr><th>Light</th><th>Pin</th><th className="n">Votes</th><th className="n">Share</th><th className="n">PWM</th></tr></thead>
          <tbody>
            {LEDS.map(l => <tr key={l.id}>
              <td><i className="tm-dot" style={{ background: color(l.id) }} />{label(l.id)}</td><td>{l.pin}</td>
              <td className="n">{tree?.counts[l.id] ?? '—'}</td>
              <td className="n"><span className="tm-bar"><span style={{ width: `${share(l.id) * 100}%`, background: color(l.id) }} /></span>{tree ? `${Math.round(share(l.id) * 100)}%` : '—'}</td>
              <td className="n">{tree ? `${pwm(share(l.id))}/255` : '—'}</td>
            </tr>)}
            <tr><td><i className="tm-dot" style={{ background: '#fffdf3' }} />Top orb</td><td>14, 32, 15</td><td className="n" colSpan={2}>{tree ? (tree.topWhite ? 'white' : 'off') : '—'}</td><td className="n">{tree ? (tree.topWhite ? '60/255/255' : '0/0/0') : '—'}</td></tr>
          </tbody>
        </table></div>

        <form className="tm-key" onSubmit={saveKey}>
          <label htmlFor="tm-key">API key (<code>TREE_API_KEY</code>)</label>
          <div><input id="tm-key" type="password" autoComplete="off" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Paste the key from .env.local" /><button type="submit">Use key</button></div>
          <p>Kept only in this browser. Leave empty if the site has no key set.</p>
        </form>
      </div>

      <div>
        <h2>Latest letters in the feed</h2>
        {!tree || tree.ornaments.length === 0
          ? <p className="tm-empty">{tree ? 'No letters yet. Write one on the site and it appears here within about 30 seconds.' : 'Waiting for data.'}</p>
          : <ol className="tm-list">{tree.ornaments.map(o => <li key={o.id}>
              <span className="tm-num">{o.ornament + 1}</span>
              <span>{(o.feelings?.length ? o.feelings : [o.feeling]).map(f => <span key={f} className="tm-feel"><i className="tm-dot" style={{ background: color(f) }} />{label(f)}</span>)} <small>from the words</small></span>
              <span>{o.photoFeeling ? <><i className="tm-dot" style={{ background: color(o.photoFeeling) }} />{label(o.photoFeeling)} <small>from the photo</small></> : <small>no photo with faces</small>}</span>
            </li>)}</ol>}
        <p className="tm-meta">{tree ? `Feed updated ${new Date(tree.updatedAt).toLocaleString()}` : ''}</p>
        <button className="tm-raw" onClick={() => setShowRaw(s => !s)} aria-expanded={showRaw}>{showRaw ? 'Hide' : 'Show'} raw JSON</button>
        {showRaw && <pre>{raw}</pre>}
      </div>
    </section>
  </main>;
}
