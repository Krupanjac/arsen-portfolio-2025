import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject } from '@angular/core';

interface Answers {
  id: number; created_at: number; rating: number; design: number | null; performance: number | null;
  relationship: string | null; name: string | null; note: string | null; lang: string | null;
}
type Scale = 'rating' | 'design' | 'performance';

const WHO: Record<string, string> = {
  recruiter: 'Hiring', friend: 'Friend or family', colleague: 'Worked together', online: 'Found the site online', other: 'Other', prefer_not: 'Rather not say',
};

/** The Dashboard's tab with the answers from the site: all together, then person by person. */
@Component({
  selector: 'app-feedback',
  templateUrl: './feedback.component.html',
  styleUrl: './feedback.component.scss',
})
export class FeedbackComponent implements OnInit {
  private readonly http = inject(HttpClient);

  readonly scales: ReadonlyArray<{ key: Scale; label: string }> = [
    { key: 'rating', label: 'Overall impression' }, { key: 'design', label: 'Easy to find things' }, { key: 'performance', label: 'Runs smoothly' },
  ];
  state: 'loading' | 'ready' | 'signed-out' | 'failed' = 'loading';
  people: Answers[] = [];
  totals: Array<{ label: string; average: string; bars: Array<{ value: number; n: number; share: number }> }> = [];
  groups: Array<{ name: string; n: number; average: string }> = [];

  ngOnInit() { this.load(); }

  load() {
    this.state = 'loading';
    this.http.get<Answers[]>('/api/rating').subscribe({
      next: (people) => {
        this.people = people;
        this.totals = this.scales.map(({ key, label }) => {
          const scores = people.map((p) => p[key]).filter((n): n is number => n !== null);
          const counts = [5, 4, 3, 2, 1].map((value) => ({ value, n: scores.filter((s) => s === value).length }));
          const most = Math.max(1, ...counts.map(({ n }) => n));
          return { label, average: this.average(scores), bars: counts.map((c) => ({ ...c, share: c.n / most })) };
        });
        this.groups = Object.keys(WHO).map((who) => people.filter((p) => p.relationship === who)).filter((g) => g.length)
          .map((g) => ({ name: this.who(g[0]), n: g.length, average: this.average(g.map((p) => p.rating)) })).sort((a, b) => b.n - a.n);
        this.state = 'ready';
      },
      error: (e: HttpErrorResponse) => { this.state = e.status === 401 || e.status === 403 ? 'signed-out' : 'failed'; },
    });
  }

  who(person: Answers): string { return WHO[person.relationship ?? ''] ?? 'Not said'; }

  date(seconds: number): string {
    return new Date(seconds * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  private average(scores: number[]): string {
    return scores.length ? (scores.reduce((sum, n) => sum + n, 0) / scores.length).toFixed(1) : '0';
  }
}
