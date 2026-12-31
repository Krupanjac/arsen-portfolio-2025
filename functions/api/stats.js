import { getTokenFromRequest, unauthorizedJSON } from './_auth.js';
import { verifyJWT } from './login.js';
import { day } from './_stats.js';

const RANGES = [7, 30, 90, 365];

// GET /api/stats?days=30: the totals of the last days for the Dashboard, and of as many days before them.
export async function onRequestGet({ request, env }) {
  const user = await verifyJWT(getTokenFromRequest(request), env.JWT_SECRET);
  if (!user) return unauthorizedJSON();

  const asked = Number(new URL(request.url).searchParams.get('days'));
  const days = RANGES.includes(asked) ? asked : 30;
  const from = day(days - 1);
  const db = env.PORTFOLIO;
  const totals = `SELECT kind, name, SUM(n) AS n FROM stats WHERE day >= ? AND day < ? AND kind <> 'visitor' GROUP BY kind, name ORDER BY n DESC, name`;
  try {
    const [daily, now, before, first, visitors] = await db.batch([
      db.prepare(`SELECT day, SUM(CASE name WHEN 'visit' THEN n ELSE 0 END) AS visits, SUM(CASE name WHEN 'view' THEN n ELSE 0 END) AS views
        FROM stats WHERE kind = 'page' AND day >= ? GROUP BY day ORDER BY day`).bind(from),
      db.prepare(totals).bind(from, '9999'),
      db.prepare(totals).bind(day(2 * days - 1), from),
      db.prepare('SELECT MIN(day) AS day FROM stats'),
      db.prepare("SELECT day, CAST(name AS INTEGER) AS away, n FROM stats WHERE kind = 'visitor' AND day >= ? ORDER BY day").bind(day(2 * days - 1)),
    ]);
    return new Response(JSON.stringify({
      from, to: day(), since: first.results[0]?.day ?? null, daily: daily.results, now: now.results, before: before.results, visitors: visitors.results,
    }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch {
    return new Response(JSON.stringify({ error: 'Stats are not available' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
