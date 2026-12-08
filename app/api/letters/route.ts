import { letterStore, photoStore } from '@/db';
import { cities, stickers } from '@/app/lib/data';
import { letterFeeling } from '@/app/lib/letter-feeling';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;
export async function GET() {
  try {
    const rows = await letterStore.recent();
    return Response.json({ letters: rows }, {headers:{'Cache-Control':'no-store'}});
  } catch { return Response.json({error:'The post is taking a little longer. Please try again.'},{status:503}); }
}
export async function POST(request:Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return Response.json({error:'Please send your letter from this website.'},{status:403});
  if (Number(request.headers.get('content-length')) > 640000) return Response.json({error:'This letter is a little too long.'},{status:413});
  let data;
  try { const raw = await request.text(); if(raw.length > 620000) return Response.json({error:'This letter is a little too long.'},{status:413}); data = JSON.parse(raw); }
  catch { return Response.json({error:'Please check your letter and try again.'},{status:400}); }
  if (!data || typeof data.body !== 'string' || data.body.trim().length < 10 || data.body.length > 2000 ||
      !cities.some(c=>c.id===data.cityId) || !stickers.some(s=>s.id===data.sticker) ||
      typeof data.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(data.id))
    return Response.json({error:'Please add your letter, a sticker, and a city.'},{status:400});
  const photo = data.photo == null ? null : String(data.photo);
  if (photo && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 600000))
    return Response.json({error:'That photo could not be attached. Try a smaller JPEG or PNG.'},{status:400});
  const faces = Array.isArray(data.faces) ? data.faces.filter((f:unknown)=>typeof f==='string' && /^[a-z]{3,10}$/.test(f)).slice(0,12) : [];
  let stage = 'emotion';
  try {
    // The letter's feelings are read here from its words (+ photo faces): `emotion` is the strongest, `feelings` all of them.
    const { feeling, feelings } = await letterFeeling(data.body.trim(), photo ? faces : []);
    stage = 'photo';
    if (photo) await photoStore.save(data.id, photo);
    const letter = {id:data.id,body:data.body.trim(),emotion:feeling,feelings,sticker:data.sticker,cityId:data.cityId,createdAt:Date.now(),...(photo?{photo:true,faces}:{})};
    stage = 'storage';
    const saved = await letterStore.save(letter);
    return Response.json({letter:saved},{status:201});
  } catch (error) {
    const name = error instanceof Error ? error.constructor.name : 'UnknownError';
    const code = /^[A-Za-z]+Error$/.test(name) ? name : 'StorageError';
    // The class name is often shortened by the production build, so also log the real message (server logs only, never sent to the browser).
    console.error('letter-send-failed', { stage, code, name, message: error instanceof Error ? error.message : String(error) });
    return Response.json({error:`Your letter could not be sent yet (${stage}/${code}). Your draft is still here; please try again.`},{status:503});
  }
}
