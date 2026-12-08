import { letterStore, simulationStore } from '@/db';
import { treeVotes, votesFromCounts } from '@/app/lib/feelings';
import { SimulationConflict, validCounts } from '@/db/simulation-store';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
async function snapshot() {
  const [simulation, rows] = await Promise.all([simulationStore.read(), letterStore.recent()]);
  const live = treeVotes(rows);
  return { ...simulation, live, effective: simulation.counts ? votesFromCounts(simulation.counts) : live };
}
// Public, aggregate-only showcase controls. The private device API key never reaches the browser.
export async function GET() {
  try { return Response.json(await snapshot(), { headers }); }
  catch { return Response.json({ error: 'Could not read the tree.' }, { status: 503, headers }); }
}
export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  let sameOrigin = false;
  try { sameOrigin = !!origin && new URL(origin).host === request.headers.get('host'); } catch {}
  if (!sameOrigin)
    return Response.json({ error: 'Use the controls on this website.' }, { status: 403, headers });
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return Response.json({ error: 'Expected JSON.' }, { status: 415, headers });
  let body;
  try { const text = await request.text(); if (text.length > 1024) throw Error(); body = JSON.parse(text); }
  catch { return Response.json({ error: 'Invalid request.' }, { status: 400, headers }); }
  if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0 || (body.counts !== null && !validCounts(body.counts)))
    return Response.json({ error: 'Use four whole-number counts from 0 to 100.' }, { status: 400, headers });
  try {
    await simulationStore.set(body.counts, body.revision);
    return Response.json(await snapshot(), { headers });
  } catch (error) {
    return Response.json({ error: error instanceof SimulationConflict ? error.message : 'Could not save the tree. Please retry.' },
      { status: error instanceof SimulationConflict ? 409 : 503, headers });
  }
}
