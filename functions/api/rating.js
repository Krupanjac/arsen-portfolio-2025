const SITES = new Set(['krupanjac.dev', 'www.krupanjac.dev', 'localhost', '127.0.0.1']);
const RELATIONSHIPS = new Set(['recruiter', 'friend', 'colleague', 'online', 'other', 'prefer_not']);

export async function onRequestPost({ request, env }) {
  let origin = '';
  try { origin = new URL(request.headers.get('Origin') ?? '').hostname; } catch {}
  if (!SITES.has(origin)) return new Response(null, { status: 204 });

  const text = await request.text();
  if (text.length > 300) return new Response('Invalid rating', { status: 400 });
  let body;
  try { body = JSON.parse(text); } catch { return new Response('Invalid rating', { status: 400 }); }
  if (!Number.isInteger(body?.rating) || body.rating < 1 || body.rating > 5
      || (body.design !== null && body.design !== undefined && (!Number.isInteger(body.design) || body.design < 1 || body.design > 5))
      || (body.performance !== null && body.performance !== undefined && (!Number.isInteger(body.performance) || body.performance < 1 || body.performance > 5))
      || (body.relationship !== null && body.relationship !== undefined && !RELATIONSHIPS.has(body.relationship))) {
    return new Response('Invalid rating', { status: 400 });
  }

  try {
    const statements = [env.PORTFOLIO.prepare(`
      INSERT INTO website_ratings (rating, n) VALUES (?, 1)
      ON CONFLICT (rating) DO UPDATE SET n = n + 1
    `).bind(body.rating)];
    for (const aspect of ['design', 'performance']) {
      if (body[aspect] == null) continue;
      statements.push(env.PORTFOLIO.prepare(`
        INSERT INTO website_feedback (aspect, value, n) VALUES (?, ?, 1)
        ON CONFLICT (aspect, value) DO UPDATE SET n = n + 1
      `).bind(aspect, String(body[aspect])));
    }
    if (body.relationship) {
      statements.push(env.PORTFOLIO.prepare(`
        INSERT INTO website_feedback (aspect, value, n) VALUES ('relationship', ?, 1)
        ON CONFLICT (aspect, value) DO UPDATE SET n = n + 1
      `).bind(body.relationship));
    }
    await env.PORTFOLIO.batch(statements);
    return new Response(null, { status: 204 });
  } catch {
    return new Response('Rating unavailable', { status: 503 });
  }
}
