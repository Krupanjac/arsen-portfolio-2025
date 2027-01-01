import { getTokenFromRequest, unauthorizedJSON } from './_auth.js';
import { verifyJWT } from './login.js';

const SITES = new Set(['krupanjac.dev', 'www.krupanjac.dev', 'localhost', '127.0.0.1']); // not the previews: they share the database
const RELATIONSHIPS = new Set(['recruiter', 'friend', 'colleague', 'online', 'other', 'prefer_not']);
const ANSWERS_A_DAY = 200; // the form is public: this keeps a script from filling the table
const SHOWN = 500;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const score = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const text = (value, max) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

// POST /api/rating: one person's answers.
export async function onRequestPost({ request, env }) {
  let origin = '';
  try { origin = new URL(request.headers.get('Origin') ?? '').hostname; } catch {}
  if (!SITES.has(origin)) return new Response(null, { status: 204 });

  const raw = await request.text();
  let body = null;
  try { if (raw.length <= 4000) body = JSON.parse(raw); } catch {}
  if (!score(body?.rating) || [body.design, body.performance].some((n) => n != null && !score(n))
      || (body.relationship != null && !RELATIONSHIPS.has(body.relationship))) {
    return json({ error: 'Invalid answers' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  try {
    const { meta } = await env.PORTFOLIO.prepare(`
      INSERT INTO feedback (created_at, rating, design, performance, relationship, name, note, lang)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE (SELECT COUNT(*) FROM feedback WHERE created_at > ?1 - 86400) < ${ANSWERS_A_DAY}
    `).bind(now, body.rating, body.design ?? null, body.performance ?? null, body.relationship ?? null,
      text(body.name, 60), text(body.note, 1000), body.lang === 'sr' ? 'sr' : 'en').run();
    return meta.changes ? new Response(null, { status: 204 }) : json({ error: 'Too many answers today' }, 429);
  } catch {
    return json({ error: 'Feedback is not available' }, 503);
  }
}

// GET /api/rating: every person's answers, newest first, for the Dashboard.
export async function onRequestGet({ request, env }) {
  if (!await verifyJWT(getTokenFromRequest(request), env.JWT_SECRET)) return unauthorizedJSON();
  try {
    const { results } = await env.PORTFOLIO.prepare(`SELECT * FROM feedback ORDER BY created_at DESC, id DESC LIMIT ${SHOWN}`).all();
    return json(results);
  } catch {
    return json({ error: 'Feedback is not available' }, 500);
  }
}
