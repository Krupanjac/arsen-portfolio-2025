import { Component, OnInit, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { sourceName } from './sources';
import { Stats } from './stats';

interface Place { name: string; people: number; bars: Array<{ label: string; n: number; percent: number }> }

const OUTCOMES = [
  { key: 'read', label: 'Got to Experience' }, { key: 'project', label: 'Opened a project' },
  { key: 'resume', label: 'Opened the résumé' }, { key: 'contact', label: 'Email or copied address' },
];

/** The Dashboard's Results tab: for every place people came from, how many of them did something on the site. */
@Component({
  selector: 'app-results',
  templateUrl: './results.component.html',
  styleUrl: './results.component.scss',
})
export class ResultsComponent implements OnInit {
  private readonly http = inject(HttpClient);

  readonly ranges = [{ days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }, { days: 365, label: 'Year' }];
  days = 30;
  state: 'loading' | 'ready' | 'signed-out' | 'failed' = 'loading';
  places: Place[] = [];

  ngOnInit() { this.load(this.days); }

  load(days: number) {
    this.days = days;
    this.state = 'loading';
    this.http.get<Stats>(`/api/stats?days=${days}`).subscribe({
      next: (stats) => {
        if (days !== this.days) return; // another range was asked for in the meantime
        this.places = this.makePlaces(stats);
        this.state = 'ready';
      },
      error: (e: HttpErrorResponse) => { if (days === this.days) this.state = e.status === 401 || e.status === 403 ? 'signed-out' : 'failed'; },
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
