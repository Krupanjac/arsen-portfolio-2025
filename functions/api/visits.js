import { getTokenFromRequest, unauthorizedJSON } from './_auth.js';
import { verifyJWT } from './login.js';

const RANGES = [7, 30, 90, 365];
const SHOWN = 1000;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// GET /api/visits?days=30: single visits, newest first, for the Dashboard. visit.js writes them.
export async function onRequestGet({ request, env }) {
  if (!await verifyJWT(getTokenFromRequest(request), env.JWT_SECRET)) return unauthorizedJSON();
  const asked = Number(new URL(request.url).searchParams.get('days'));
  const days = RANGES.includes(asked) ? asked : 365;
  try {
    // The key stays here: the Dashboard has no use for it.
    const { results } = await env.PORTFOLIO.prepare(
      `SELECT created_at, source, country, device, lang, did FROM visits WHERE created_at >= ? ORDER BY created_at DESC LIMIT ${SHOWN}`,
    ).bind(Math.floor(Date.now() / 1000) - days * 86400).all();
    return json(results);
  } catch {
    return json({ error: 'Visits are not available' }, 500);
  }
}
