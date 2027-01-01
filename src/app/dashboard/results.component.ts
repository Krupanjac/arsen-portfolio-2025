import { Component, Input, OnInit, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { BlogPost } from '../blog.service';
import { Visit } from './flow';
import { FlowComponent } from './flow.component';
import { sourceName } from './sources';
import { Stats, back } from './stats';

interface Place { name: string; people: number; bars: Array<{ label: string; n: number; percent: number }> }

interface Graph { label: string; total: number; max: number; values: number[] }

const GRAPHS = [
  { key: 'visit', label: 'Visits' }, { key: 'read', label: 'Got to Experience' }, { key: 'project', label: 'Projects opened' },
  { key: 'resume', label: 'Résumé opened' }, { key: 'contact', label: 'Email or copied address' },
];
const STEPS: Record<string, string> = {
  'section:experience': 'Experience', 'section:projects': 'Projects', 'section:about': 'About', 'section:contact': 'Contact',
  'action:resume': 'Résumé', 'action:email': 'Email', 'action:copy': 'Copied address', 'action:github': 'GitHub', 'action:linkedin': 'LinkedIn',
  'action:instagram': 'Instagram', 'action:steam': 'Steam', 'action:link': 'Another site', 'action:renderer': 'Fullscreen renderer',
};
const SHOWN = 8;
const OUTCOMES = [
  { key: 'read', label: 'Got to Experience' }, { key: 'project', label: 'Opened a project' },
  { key: 'resume', label: 'Opened the résumé' }, { key: 'contact', label: 'Email or copied address' },
];

/** The Dashboard's Results tab: use of the site per day, per place people came from, and visit by visit. */
@Component({
  selector: 'app-results',
  imports: [FlowComponent],
  templateUrl: './results.component.html',
  styleUrl: './results.component.scss',
})
export class ResultsComponent implements OnInit {
  @Input() posts: BlogPost[] = [];
  private readonly http = inject(HttpClient);
  private readonly countries = new Intl.DisplayNames(['en'], { type: 'region' });

  readonly ranges = [{ days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }, { days: 365, label: 'Year' }];
  days = 30;
  state: 'loading' | 'ready' | 'signed-out' | 'failed' = 'loading';
  places: Place[] = [];
  graphs: Graph[] = [];
  /** What each column stands for: a day, or a week when the range is a year. */
  spans: string[] = [];
  /** The column under the pointer, the same one in every graph. */
  active: number | null = null;
  /** null when they didn't load. */
  visits: Visit[] | null = [];
  all = false;
  /** The visit whose way is lit in the diagram. */
  picked: Visit | null = null;

  ngOnInit() { this.load(this.days); }

  load(days: number) {
    this.days = days;
    this.state = 'loading';
    this.active = null;
    this.all = false;
    this.picked = null;
    this.http.get<Stats>(`/api/stats?days=${days}`).subscribe({
      next: (stats) => {
        if (days !== this.days) return; // another range was asked for in the meantime
        this.places = this.makePlaces(stats);
        this.makeGraphs(stats, days === 365 ? 7 : 1);
        this.state = 'ready';
      },
      error: (e: HttpErrorResponse) => { if (days === this.days) this.state = e.status === 401 || e.status === 403 ? 'signed-out' : 'failed'; },
    });
    this.http.get<Visit[]>(`/api/visits?days=${days}`).subscribe({
      next: (visits) => { if (days === this.days) this.visits = visits; },
      error: () => { if (days === this.days) this.visits = null; },
    });
  }

  get shown(): Visit[] { return this.all ? this.visits ?? [] : (this.visits ?? []).slice(0, SHOWN); }

  pick(visit: Visit, diagram: HTMLElement) {
    this.picked = this.picked === visit ? null : visit;
    if (this.picked) diagram.scrollIntoView({ block: 'nearest' });
  }

  place({ source }: Visit): string { return sourceName(source); }

  about({ country, device, lang }: Visit): string {
    const where = country === 'XX' ? 'Unknown country' : country === 'T1' ? 'Tor' : this.countries.of(country) ?? country;
    return [where, device, lang === 'sr' ? 'Serbian' : 'English'].join(', ');
  }

  when(seconds: number): string {
    return new Date(seconds * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Belgrade' });
  }

  /** What the visit did, in order; `own` marks what was opened or clicked, and not only scrolled to. */
  steps({ did }: Visit): Array<{ text: string; own: boolean }> {
    return did.split(' ').filter(Boolean).map((step) => ({
      text: STEPS[step] ?? this.posts.find(({ id }) => step === `project:${id}`)?.title ?? 'Deleted project',
      own: !step.startsWith('section:'),
    }));
  }

  private makeGraphs({ from, to, usage }: Stats, size: number) {
    const date = (day: string) => new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const spans: Array<[string, string]> = [];
    for (let end = to; end >= from; end = back(end, size)) {
      const start = back(end, size - 1);
      spans.unshift([start < from ? from : start, end]);
    }
    this.spans = spans.map(([a, b]) => (a === b ? date(a) : `${date(a)} to ${date(b)}`));
    this.graphs = GRAPHS.map(({ key, label }) => {
      const rows = usage.filter(({ what }) => what === key);
      const values = spans.map(([a, b]) => rows.reduce((sum, { day, n }) => sum + (day >= a && day <= b ? n : 0), 0));
      return { label, values, max: Math.max(1, ...values), total: values.reduce((a, b) => a + b, 0) };
    });
  }

  private makePlaces(stats: Stats): Place[] {
    const places = new Map<string, Map<string, number>>();
    const everyone = new Map<string, number>();
    for (const { kind, name, n } of stats.unique.now) {
      if (kind !== 'from') continue;
      const [source, outcome] = name.split('/');
      const label = sourceName(source);
      const place = places.get(label) ?? places.set(label, new Map()).get(label)!;
      for (const counts of [place, everyone]) counts.set(outcome, (counts.get(outcome) ?? 0) + n);
    }
    const make = (name: string, counts: Map<string, number>): Place => {
      const people = counts.get('visit') ?? 0;
      return {
        name, people,
        bars: OUTCOMES.map(({ key, label }) => {
          const n = counts.get(key) ?? 0;
          return { label, n, percent: people ? Math.min(100, Math.round(100 * n / people)) : 0 };
        }),
      };
    };
    const all = Array.from(places, ([name, counts]) => make(name, counts)).sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));
    return all.length > 1 ? [make('All places', everyone), ...all] : all;
  }
}
