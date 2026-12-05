import { photoStore } from '@/db';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// Serves a letter's photo/postcard as a plain JPEG.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found', { status: 404 });
  try {
    const dataUrl = await photoStore.read(id);
    if (!dataUrl) return new Response('Not found', { status: 404 });
    return new Response(Buffer.from(dataUrl.split(',')[1], 'base64'), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } });
  } catch { return new Response('Photo unavailable', { status: 503 }); }
}
