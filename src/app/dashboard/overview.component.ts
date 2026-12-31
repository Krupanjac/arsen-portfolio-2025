import { Component, Input, OnChanges, OnInit, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { BlogPost } from '../blog.service';
import { Column, Stats, back, columns, ticks, total, visitors } from './stats';

interface Row { name: string; unique: number; n: number; uniqueShare: number; share: number }
interface Tile { label: string; n: number; change: string }
interface List { title: string; note?: string; rows: Row[]; more: number }

const ROWS = 8;
const SECTIONS: Record<string, string> = { experience: 'Work and education', projects: 'Projects', about: 'About', contact: 'Contact' };
const ACTIONS: Record<string, string> = {
  resume: 'Opened the résumé', email: 'Started an email', copy: 'Copied the address', github: 'Went to GitHub', linkedin: 'Went to LinkedIn',
  instagram: 'Went to Instagram', steam: 'Went to Steam', link: 'Went to another site', renderer: 'Opened the fullscreen renderer',
};
/** A place is counted under its own name when the link had ?ref=, and under its address when it didn't. */
const SOURCES: ReadonlyArray<[RegExp, string]> = [
  [/^direct$/, 'Typed or unknown'],
  [/^other$/, 'Other sites'],
  [/^cv$/, 'Résumé'],
  [/^(discord|(.+\.)?discord(app)?\.com)$/, 'Discord'],
  [/^(linkedin|(.+\.)?linkedin\.com|lnkd\.in|com\.linkedin\.android)$/, 'LinkedIn'],
  [/^(github|github\.com)$/, 'GitHub'],
];
const DEVICES: Record<string, string> = { computer: 'Computer', phone: 'Phone', tablet: 'Tablet' };
const LANGS: Record<string, string> = { en: 'English', sr: 'Serbian' };

/** The Dashboard's first tab: how many visited, from where, and what they opened. */
@Component({
  selector: 'app-overview',
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.scss',
})
export class OverviewComponent implements OnInit, OnChanges {
  @Input() posts: BlogPost[] = [];
  private readonly http = inject(HttpClient);
  private readonly countries = new Intl.DisplayNames(['en'], { type: 'region' });

  readonly ranges = [{ days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }, { days: 365, label: 'Year' }];
  days = 30;
  state: 'loading' | 'ready' | 'signed-out' | 'failed' = 'loading';
  stats: Stats | null = null;

  groups: Array<{ title: string; note: string; tiles: Tile[] }> = [];
  visits = 0;
  columns: Column[] = [];
  ticks: number[] = [0, 1];
  lists: List[] = [];
  /** The column under the pointer, or the one the arrow keys are on. */
  active: number | null = null;

  ngOnInit() { this.load(this.days); }
  ngOnChanges() { if (this.stats) this.lists = this.makeLists(this.stats); }

  load(days: number) {
    this.days = days;
    this.state = 'loading';
    this.active = null;
    this.http.get<Stats>(`/api/stats?days=${days}`).subscribe({
      next: (stats) => {
        if (days !== this.days) return; // another range was asked for in the meantime
        this.stats = stats;
        this.columns = columns(stats, days === 365 ? 7 : 1);
        this.ticks = ticks(Math.max(...this.columns.map((c) => c.visits)));
        this.visits = total(stats.now, 'page', 'visit');
        this.groups = this.makeGroups(stats, days);
        this.lists = this.makeLists(stats);
        this.state = 'ready';
      },
      error: (e: HttpErrorResponse) => { if (days === this.days) this.state = e.status === 401 || e.status === 403 ? 'signed-out' : 'failed'; },
    });
  }

  get top() { return this.ticks[this.ticks.length - 1]; }

  /** Three dates are enough to read the axis. */
  get axis(): string[] {
    const c = this.columns;
    return c.length ? [c[0], c[Math.floor((c.length - 1) / 2)], c[c.length - 1]].map(({ to }) => this.date(to)) : [];
  }

  onKey(event: KeyboardEvent) {
    const last = this.columns.length - 1;
    const at = this.active ?? last + 1;
    const to = { ArrowLeft: Math.max(0, at - 1), ArrowRight: Math.min(last, at + 1), Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    this.active = to;
  }

  when({ from, to }: Column): string { return from === to ? this.date(to) : `${this.date(from)} to ${this.date(to)}`; }

  date(day: string): string {
    return new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  private makeGroups(stats: Stats, days: number) {
    const tile = (label: string, n: number, before: number): Tile =>
      ({ label, n, change: !before ? '' : n === before ? 'same as before' : `${before} in the ${days} days before` });
    const unique = (label: string, kind: string, name: string) => tile(label, total(stats.unique.now, kind, name), total(stats.unique.before, kind, name));
    const all = (label: string, kind: string, name?: string) => tile(label, total(stats.now, kind, name), total(stats.before, kind, name));
    return [
      {
        title: 'Unique', note: 'Each person counts once, however many times they came back or clicked.',
        tiles: [
          tile('Visitors', visitors(stats, stats.from, stats.to), visitors(stats, back(stats.from, days), back(stats.from, 1))),
          unique('Opened a project', 'any', 'project'), unique('Opened the résumé', 'action', 'resume'), unique('Clicked something', 'any', 'action'),
        ],
      },
      {
        title: 'Overall', note: 'Everything counts every time, also when the same person does it again.',
        tiles: [all('Visits', 'page', 'visit'), all('Projects opened', 'project'), all('Résumé opened', 'action', 'resume'), all('Clicks', 'action')],
      },
    ];
  }

  private makeLists(stats: Stats): List[] {
    const list = (title: string, kind: string, label: (name: string) => string, note?: string): List => {
      const named = new Map<string, { name: string; unique: number; n: number }>();
      const row = (name: string) => named.get(name) ?? named.set(name, { name, unique: 0, n: 0 }).get(name)!;
      for (const t of stats.now) if (t.kind === kind) row(label(t.name)).n += t.n;
      for (const t of stats.unique.now) if (t.kind === kind) row(label(t.name)).unique += t.n;
      const all = Array.from(named.values()).sort((a, b) => b.n - a.n || b.unique - a.unique);
      const max = Math.max(1, ...all.map((t) => t.n));
      const rows = all.slice(0, ROWS).map((t) => ({ ...t, share: t.n / max, uniqueShare: t.unique / max }));
      return { title, note, rows, more: Math.max(0, all.length - ROWS) };
    };
    const project = new Map(this.posts.map((p) => [String(p.id), p.title]));
    return [
      list('Projects opened', 'project', (id) => project.get(id) ?? 'Deleted project'),
      list('Where they came from', 'source', (s) => SOURCES.find(([pattern]) => pattern.test(s))?.[1] ?? s),
      list('Countries', 'country', (c) => (c === 'XX' ? 'Unknown' : c === 'T1' ? 'Tor' : this.countries.of(c) ?? c)),
      list('How far they read', 'section', (s) => SECTIONS[s] ?? s, 'How many got to each section.'),
      list('What they clicked', 'action', (a) => ACTIONS[a] ?? a),
      list('Device', 'device', (d) => DEVICES[d] ?? d),
      list('Language', 'lang', (l) => LANGS[l] ?? l),
    ];
  }
}
