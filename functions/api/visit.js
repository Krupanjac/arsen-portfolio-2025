import { getTokenFromRequest } from './_auth.js';
import { verifyJWT } from './login.js';
import { day } from './_stats.js';

// Counts what happens on the site as daily totals (table stats), and keeps a row per visit for 90 days
// (table visits). Nothing says who the visitor is: no cookie, no address, and no id that outlives the visit. Sent by VisitsService with navigator.sendBeacon.

const SITES = new Set(['krupanjac.dev', 'www.krupanjac.dev', 'localhost', '127.0.0.1']); // not the previews: they share the database
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|curl|wget|python|axios|okhttp|facebookexternalhit/i;
const NAMES = {
  section: new Set(['experience', 'projects', 'about', 'contact']),
  action: new Set(['resume', 'email', 'copy', 'github', 'linkedin', 'instagram', 'steam', 'link', 'renderer']),
};
/** What the Dashboard's Results tab follows per source; VisitsService has the same list. */
const outcomeOf = (kind, name) => kind === 'project' ? 'project'
  : { 'section experience': 'read', 'action resume': 'resume', 'action email': 'contact', 'action copy': 'contact' }[`${kind} ${name}`] ?? null;
const SOURCE = /^[a-z0-9][a-z0-9.-]{0,79}$/;
const SOURCES_A_DAY = 100;
const VISITS_A_DAY = 500;
const KEPT_DAYS = 90;
const KEY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/; // random, new for every visit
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
  const rows = new Map();
  const add = (kind, name, post = null) => {
    const key = `${kind} ${name}`;
    rows.set(key, [kind, name, (rows.get(key)?.[2] ?? 0) + 1, post]);
  };
  // `away`: days since this browser last did it, null for never. 0 is the same day again, which isn't
  // new in any period. stats.js counts unique visitors from it.
  const isNew = (away) => away === null || (Number.isInteger(away) && away > 0);
  const pad = (away) => String(Math.min(away ?? YEAR, YEAR)).padStart(3, '0');
  const addUnique = (kind, name, away, post) => { if (isNew(away)) add(`unique/${kind}`, `${pad(away)}/${name}`, post); };
  const batch = [];
  const single = []; // for the table visits
  const key = KEY.test(body?.key) ? body.key : null;
  const now = Math.floor(Date.now() / 1000);
  const sourceOf = (sent) => { const s = String(sent ?? '').toLowerCase(); return SOURCE.test(s) ? s : 'direct'; };
  // unique/from, '012/youtube/project': a person who came from YouTube opened a project. Only for a source
  // that was counted today or yesterday (the visit may have begun before midnight), else for 'other'.
  const addOutcome = (source, outcome, away) => {
    if (!isNew(away)) return;
    batch.push(db.prepare(`
      INSERT INTO stats (day, kind, name, n)
      SELECT ?1, 'unique/from', ?4 || '/' ||
        CASE WHEN EXISTS (SELECT 1 FROM stats WHERE day IN (?1, ?2) AND kind = 'source' AND name = ?3) THEN ?3 ELSE 'other' END || '/' || ?5, 1
      WHERE true
      ON CONFLICT (day, kind, name) DO UPDATE SET n = n + 1`)
      .bind(today, day(1), source, pad(away), outcome));
  };

  if (body?.view) {
    add('page', 'view');
    if (body.view.visit === true) {
      const { away } = body.view;
      const country = request.cf?.country;
      const inCountry = /^[A-Z][A-Z0-9]$/.test(country ?? '') ? country : 'XX';
      const about = {
        country: inCountry,
        // Cloudflare's guess from the address, which itself is never kept. 'RS/' when it has none.
        city: `${inCountry}/${String(request.cf?.city ?? '').replaceAll('/', ' ').slice(0, 60)}`,
        device: /ipad|tablet/i.test(agent) ? 'tablet' : /mobi|android/i.test(agent) ? 'phone' : 'computer',
        lang: body.view.lang === 'sr' ? 'sr' : 'en',
      };
      add('page', 'visit');
      if (isNew(away)) add('visitor', pad(away));
      for (const [kind, name] of Object.entries(about)) {
        add(kind, name);
        addUnique(kind, name, away);
      }
      // Anyone can send any source, so a day holds a limited number of different ones.
      const source = sourceOf(body.view.source);
      batch.push(db.prepare(`
        INSERT INTO stats (day, kind, name, n)
        SELECT ?1, 'source', CASE WHEN (SELECT COUNT(*) FROM stats WHERE day = ?1 AND kind = 'source') < ?3
          OR EXISTS (SELECT 1 FROM stats WHERE day = ?1 AND kind = 'source' AND name = ?2) THEN ?2 ELSE 'other' END, 1
        WHERE true
        ON CONFLICT (day, kind, name) DO UPDATE SET n = n + 1`)
        .bind(today, source, SOURCES_A_DAY));
      // Counted from the last visit from the same place, so that somebody who already knew the site is
      // new to a link they haven't used. Pages loaded before this was sent have only `away`.
      const sourceAway = body.view.sourceAway === undefined ? away : body.view.sourceAway;
      if (isNew(sourceAway)) {
        batch.push(db.prepare(`
          INSERT INTO stats (day, kind, name, n)
          SELECT ?1, 'unique/source', ?3 || '/' ||
            CASE WHEN EXISTS (SELECT 1 FROM stats WHERE day = ?1 AND kind = 'source' AND name = ?2) THEN ?2 ELSE 'other' END, 1
          WHERE true
          ON CONFLICT (day, kind, name) DO UPDATE SET n = n + 1`)
          .bind(today, source, pad(sourceAway)));
      }
      addOutcome(source, 'visit', sourceAway);
      if (key) {
        single.push(
          db.prepare('DELETE FROM visits WHERE created_at < ?').bind(now - KEPT_DAYS * 86400),
          db.prepare(`INSERT OR IGNORE INTO visits (key, created_at, source, country, device, lang)
            SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM visits WHERE created_at > ?2 - 86400) < ${VISITS_A_DAY}`)
            .bind(key, now, source, inCountry, about.device, about.lang),
        );
      }
    }
  }

  const did = new Set();
  for (const event of Array.isArray(body?.events) ? body.events.slice(0, 40) : []) {
    const [kind, name, away, kindAway, fromAway] = Array.isArray(event) ? event : [];
    const post = kind === 'project' && Number.isInteger(name) ? name : null;
    if (post === null && !(Object.hasOwn(NAMES, kind) && NAMES[kind].has(name))) continue;
    add(kind, String(name), post);
    did.add(`${kind}:${name}`);
    addUnique(kind, String(name), away, post);
    addUnique('any', kind, kindAway, post);
    const outcome = outcomeOf(kind, name);
    // Pages loaded before this was sent have neither the source nor the days.
    if (outcome && body.source !== undefined && fromAway !== undefined) addOutcome(sourceOf(body.source), outcome, fromAway);
  }

  if (key && did.size) {
    single.push(db.prepare(`UPDATE visits SET did = did || COALESCE(
        (SELECT group_concat(' ' || value, '') FROM json_each(?2) WHERE instr(did || ' ', ' ' || value || ' ') = 0), '')
      WHERE key = ?1 AND created_at > ?3 AND length(did) < 1000`)
      .bind(key, JSON.stringify([...did]), now - 2 * 86400));
  }

  // One statement for all of them; a project counts only if there is such a post.
  if (rows.size) {
    batch.push(db.prepare(`
      INSERT INTO stats (day, kind, name, n)
      SELECT ?1, value ->> 0, value ->> 1, value ->> 2 FROM json_each(?2)
      WHERE value ->> 3 IS NULL OR EXISTS (SELECT 1 FROM posts WHERE id = value ->> 3)
      ON CONFLICT (day, kind, name) DO UPDATE SET n = n + excluded.n`)
      .bind(today, JSON.stringify([...rows.values()])));
  }

  try {
    if (batch.length) await db.batch(batch);
  } catch {
    console.error('Visit not counted'); // never the visitor's problem
  }
  // Apart from the totals, so that neither can cost the other.
  try {
    if (single.length) await db.batch(single);
  } catch {
    console.error('Visit not listed');
  }
  return done();
}
