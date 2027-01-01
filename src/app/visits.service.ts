import { Injectable, NgZone, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

type Kind = 'section' | 'project' | 'action';

const LINKS: ReadonlyArray<[RegExp, string]> = [
  [/^mailto:/, 'email'],
  [/^https:\/\/(www\.)?github\.com\//, 'github'],
  [/^https:\/\/(www\.)?linkedin\.com\//, 'linkedin'],
  [/^https:\/\/(www\.)?instagram\.com\//, 'instagram'],
  [/^https:\/\/steamcommunity\.com\//, 'steam'],
];

/** What the Dashboard's Results tab follows per source; functions/api/visit.js has the same list. */
function outcomeOf(kind: Kind, name: string | number): string | null {
  if (kind === 'project') return 'project';
  return ({ 'section experience': 'read', 'action resume': 'resume', 'action email': 'contact', 'action copy': 'contact' } as Record<string, string>)[`${kind} ${name}`] ?? null;
}

/** One key for a place however it is written: youtube, m.youtube.com and youtube.com are the same one. */
export function place(source: string): string {
  const parts = source.split('.');
  if (parts.length < 2) return source;
  const suffix = parts.length > 2 && /^(com?|org|net)$/.test(parts[parts.length - 2]) ? 3 : 2; // google.co.uk
  return parts[parts.length - suffix];
}

/**
 * Tells /api/visit what happens on the page, for the Dashboard's daily totals. It keeps the date of
 * the last visit and of the last time each thing was done on the device, and a random key that
 * ends with the visit. It sends nothing that says who the visitor is. Things go out in batches: after ten seconds, or when the page is hidden.
 */
@Injectable({ providedIn: 'root' })
export class VisitsService {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly zone = inject(NgZone);
  private started = false;
  private queue: Array<[Kind, string | number, number | null, number | null, (number | null)?]> = [];
  /** Where this visit came from. What is done on the page is counted for it, after a reload too. */
  private source = 'direct';
  /** Joins what is done later to this visit's row. A new visit gets a new one. */
  private key?: string;
  private timer?: ReturnType<typeof setTimeout>;

  start() {
    if (!this.browser || this.started || navigator.webdriver) return;
    // Chrome may load the page before anyone opens it; it counts when it is shown.
    if ((document as Document & { prerendering?: boolean }).prerendering) {
      document.addEventListener('prerenderingchange', () => this.start(), { once: true });
      return;
    }
    this.started = true;
    const view = this.view();
    this.send({ view, key: this.key });
    this.zone.runOutsideAngular(() => this.listen());
  }

  private listen() {
    document.addEventListener('click', ({ target }) => {
      const href = (target as Element | null)?.closest?.('a[href]')?.getAttribute('href') ?? '';
      const name = LINKS.find(([pattern]) => pattern.test(href))?.[1] ?? (/^https?:/.test(href) ? 'link' : null);
      if (name) this.count('action', name);
    }, { capture: true, passive: true });

    // A section is reached when it crosses the middle of the window.
    const reached = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        this.count('section', target.id);
        reached.unobserve(target);
      }
    }, { rootMargin: '-50% 0px -50% 0px' });
    for (const id of ['experience', 'projects', 'about', 'contact']) {
      const section = document.getElementById(id);
      if (section) reached.observe(section);
    }

    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(); });
    window.addEventListener('pagehide', () => this.flush());
  }

  count(kind: Kind, name: string | number) {
    if (!this.started) return;
    // Also for the kind as a whole: "opened a project", whichever it was.
    const outcome = outcomeOf(kind, name);
    this.queue.push([kind, name, this.away(`/${kind}/${name}`), this.away(`/${kind}`), outcome ? this.away(`/from/${place(this.source)}/${outcome}`) : undefined]);
    // Outside Angular: its zone would check the whole page for this.
    this.timer ??= this.zone.runOutsideAngular(() => setTimeout(() => this.flush(), 10_000));
  }

  private flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.queue.length) return;
    this.send({ events: this.queue, source: this.source, key: this.key });
    this.queue = [];
  }

  /** A reload, or coming back with the back button, is a view but not a new visit. */
  private view() {
    const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    let from = '';
    try { from = new URL(document.referrer).hostname.replace(/^www\./, ''); } catch {}
    const own = from === location.hostname.replace(/^www\./, '');
    const query = new URLSearchParams(location.search);
    const visit = !own && (!entry || entry.type === 'navigate');
    let source = (query.get('utm_source') || query.get('ref') || (own ? '' : from) || 'direct').toLowerCase();
    try {
      if (visit) {
        sessionStorage.setItem('source', source);
        sessionStorage.setItem('visit', crypto.randomUUID());
      } else source = sessionStorage.getItem('source') ?? source;
      this.key = sessionStorage.getItem('visit') ?? undefined;
    } catch {}
    this.source = source;
    return {
      visit,
      away: visit ? this.away() : undefined,
      source,
      sourceAway: visit ? this.away(`/source/${place(source)}`) : undefined,
      lang: document.documentElement.lang.startsWith('sr') ? 'sr' : 'en',
    };
  }

  /**
   * Days since this browser last visited, last came from a place, or last did `what`: 0 for today, null for never. It is
   * enough to count each browser once in any period, without an id.
   */
  private away(what = ''): number | null {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Belgrade' });
    try {
      const last = Date.parse(localStorage.getItem(`visited${what}`) ?? '');
      localStorage.setItem(`visited${what}`, today);
      return Number.isNaN(last) ? null : Math.max(0, Math.round((Date.parse(today) - last) / 86_400_000));
    } catch {
      return null;
    }
  }

  private send(body: unknown) {
    try { navigator.sendBeacon('/api/visit', JSON.stringify(body)); } catch {}
  }
}
