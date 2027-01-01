const SITES = new Set(['krupanjac.dev', 'www.krupanjac.dev', 'localhost', '127.0.0.1']);

export async function onRequestPost({ request, env }) {
  let origin = '';
  try { origin = new URL(request.headers.get('Origin') ?? '').hostname; } catch {}
  if (!SITES.has(origin)) return new Response(null, { status: 204 });

  const text = await request.text();
  if (text.length > 100) return new Response('Invalid rating', { status: 400 });
  let body;
  try { body = JSON.parse(text); } catch { return new Response('Invalid rating', { status: 400 }); }
  if (!Number.isInteger(body?.rating) || body.rating < 1 || body.rating > 5) {
    return new Response('Invalid rating', { status: 400 });
  }

  try {
    await env.PORTFOLIO.prepare(`
      INSERT INTO website_ratings (rating, n) VALUES (?, 1)
      ON CONFLICT (rating) DO UPDATE SET n = n + 1
    `).bind(body.rating).run();
    return new Response(null, { status: 204 });
  } catch {
    return new Response('Rating unavailable', { status: 503 });
  }
}
