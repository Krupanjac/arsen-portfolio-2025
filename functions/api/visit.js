import { getTokenFromRequest } from './_auth.js';
import { verifyJWT } from './login.js';
import { day } from './_stats.js';

// Counts what happens on the site as daily totals (table stats). Nothing about the visitor is
// kept: no cookie, no address, no id. Sent by VisitsService with navigator.sendBeacon.

const SITES = new Set(['krupanjac.dev', 'www.krupanjac.dev', 'localhost', '127.0.0.1']); // not the previews: they share the database
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|curl|wget|python|axios|okhttp|facebookexternalhit/i;
const NAMES = {
  section: new Set(['experience', 'projects', 'about', 'contact']),
  action: new Set(['resume', 'email', 'copy', 'github', 'linkedin', 'instagram', 'steam', 'link', 'renderer']),
};
const SOURCE = /^[a-z0-9][a-z0-9.-]{0,79}$/;
const SOURCES_A_DAY = 100;
const YEAR = 366; // a first visit, or the first in longer than any range of the Dashboard

const done = () => new Response(null, { status: 204 });

export async function onRequestPost({ request, env }) {
  let origin = '';
  try { origin = new URL(request.headers.get('Origin') ?? '').hostname; } catch {}
  const agent = request.headers.get('User-Agent') ?? '';
  if (!SITES.has(origin) || !agent || BOT.test(agent)) return done();
  // The owner's own visits don't count while signed in.
  if (await verifyJWT(getTokenFromRequest(request), env.JWT_SECRET).catch(() => null)) return done();

  const text = await request.text();
  if (text.length > 4000) return done();
  let body;
  try { body = JSON.parse(text); } catch { return done(); }

  const today = day();
  const db = env.PORTFOLIO;
  const add = (kind, name) => db
    .prepare('INSERT INTO stats (day, kind, name, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (day, kind, name) DO UPDATE SET n = n + 1')
    .bind(today, kind, name);
  const batch = [];

  if (body?.view) {
    batch.push(add('page', 'view'));
    if (body.view.visit === true) {
      const country = request.cf?.country;
      batch.push(
        add('page', 'visit'),
        add('country', /^[A-Z][A-Z0-9]$/.test(country ?? '') ? country : 'XX'),
        add('device', /ipad|tablet/i.test(agent) ? 'tablet' : /mobi|android/i.test(agent) ? 'phone' : 'computer'),
        add('lang', body.view.lang === 'sr' ? 'sr' : 'en'),
      );
      // A browser's first visit of the day, under the days since its last one: stats.js counts from that.
      const { away } = body.view;
      if (away === null || (Number.isInteger(away) && away > 0)) batch.push(add('visitor', String(Math.min(away ?? YEAR, YEAR))));
      // Anyone can send any source, so a day holds a limited number of different ones.
      const source = String(body.view.source ?? '').toLowerCase();
      batch.push(db.prepare(`
        INSERT INTO stats (day, kind, name, n)
        SELECT ?1, 'source', CASE WHEN (SELECT COUNT(*) FROM stats WHERE day = ?1 AND kind = 'source') < ?3
          OR EXISTS (SELECT 1 FROM stats WHERE day = ?1 AND kind = 'source' AND name = ?2) THEN ?2 ELSE 'other' END, 1
        WHERE true
        ON CONFLICT (day, kind, name) DO UPDATE SET n = n + 1`)
        .bind(today, SOURCE.test(source) ? source : 'direct', SOURCES_A_DAY));
    }
  }

  for (const event of Array.isArray(body?.events) ? body.events.slice(0, 40) : []) {
    const [kind, name] = Array.isArray(event) ? event : [];
    if (kind === 'project' && Number.isInteger(name)) {
      batch.push(db.prepare(`
        INSERT INTO stats (day, kind, name, n) SELECT ?1, 'project', CAST(id AS TEXT), 1 FROM posts WHERE id = ?2
        ON CONFLICT (day, kind, name) DO UPDATE SET n = n + 1`).bind(today, name));
    } else if (Object.hasOwn(NAMES, kind) && NAMES[kind].has(name)) {
      batch.push(add(kind, name));
    }
  }

  try {
    if (batch.length) await db.batch(batch);
  } catch {
    console.error('Visit not counted'); // never the visitor's problem
  }
  return done();
}
