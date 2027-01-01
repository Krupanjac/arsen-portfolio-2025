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
  const totals = `SELECT kind, name, SUM(n) AS n FROM stats WHERE day >= ? AND day < ? AND kind <> 'visitor' AND kind NOT LIKE 'unique/%' GROUP BY kind, name ORDER BY n DESC, name`;
  // 'unique/action', '012/github': done by a browser that hadn't for 12 days, so it is new to a period that began less than 12 days before.
  const unique = `SELECT substr(kind, 8) AS kind, substr(name, 5) AS name, SUM(n) AS n FROM stats WHERE kind LIKE 'unique/%' AND day >= ?1 AND day < ?2
    AND CAST(substr(name, 1, 3) AS INTEGER) > julianday(day) - julianday(?1) GROUP BY 1, 2`;
  try {
    const [daily, now, before, first, visitors, uniqueNow, uniqueBefore, usage] = await db.batch([
      db.prepare(`SELECT day, SUM(CASE name WHEN 'visit' THEN n ELSE 0 END) AS visits, SUM(CASE name WHEN 'view' THEN n ELSE 0 END) AS views
        FROM stats WHERE kind = 'page' AND day >= ? GROUP BY day ORDER BY day`).bind(from),
      db.prepare(totals).bind(from, '9999'),
      db.prepare(totals).bind(day(2 * days - 1), from),
      db.prepare('SELECT MIN(day) AS day FROM stats'),
      db.prepare("SELECT day, CAST(name AS INTEGER) AS away, n FROM stats WHERE kind = 'visitor' AND day >= ? ORDER BY day").bind(day(2 * days - 1)),
      db.prepare(unique).bind(from, '9999'),
      db.prepare(unique).bind(day(2 * days - 1), from),
      // What the Results tab draws per day, under the names visit.js gives the outcomes.
      db.prepare(`SELECT day, CASE WHEN kind = 'page' THEN 'visit' WHEN kind = 'section' THEN 'read' WHEN kind = 'project' THEN 'project'
          WHEN name = 'resume' THEN 'resume' ELSE 'contact' END AS what, SUM(n) AS n
        FROM stats WHERE day >= ? AND (kind = 'project' OR (kind = 'page' AND name = 'visit') OR (kind = 'section' AND name = 'experience')
          OR (kind = 'action' AND name IN ('resume', 'email', 'copy'))) GROUP BY 1, 2`).bind(from),
    ]);
    return new Response(JSON.stringify({
      from, to: day(), since: first.results[0]?.day ?? null, daily: daily.results, now: now.results, before: before.results, visitors: visitors.results,
      unique: { now: uniqueNow.results, before: uniqueBefore.results }, usage: usage.results,
    }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch {
    return new Response(JSON.stringify({ error: 'Stats are not available' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
