import { Component, OnInit, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { PLACES, shareLink, sourceName, toRef } from './sources';
import { Stats } from './stats';

/** The Dashboard's Links tab: a link for every place the site gets shared, in both languages, and the visits from there. */
@Component({
  selector: 'app-links',
  imports: [FormsModule],
  templateUrl: './links.component.html',
  styleUrl: './links.component.scss',
})
export class LinksComponent implements OnInit {
  private readonly http = inject(HttpClient);

  readonly groups = PLACES;
  readonly langs = [{ lang: 'en', label: 'English' }, { lang: 'sr', label: 'Serbian' }] as const;
  readonly link = shareLink;
  /** Different people and all visits in the last year by the place's name; null until they load, and the links work without them. */
  visits: Map<string, { unique: number; n: number }> | null = null;
  custom = '';
  copied = '';
  /** Shown to copy by hand when the browser doesn't let the page do it. */
  refused = '';
  private timer?: ReturnType<typeof setTimeout>;

  get customRef() { return toRef(this.custom); }

  ngOnInit() {
    this.http.get<Stats>('/api/stats?days=365').subscribe({
      next: ({ now, unique }) => {
        const visits = new Map<string, { unique: number; n: number }>();
        const row = (source: string) => {
          const name = sourceName(source);
          return visits.get(name) ?? visits.set(name, { unique: 0, n: 0 }).get(name)!;
        };
        for (const t of now) if (t.kind === 'source') row(t.name).n += t.n;
        for (const t of unique.now) if (t.kind === 'source') row(t.name).unique += t.n;
        this.visits = visits;
      },
      error: () => {},
    });
  }

  async copy(link: string) {
    clearTimeout(this.timer);
    this.refused = '';
    try {
      await navigator.clipboard.writeText(link);
      this.copied = link;
      this.timer = setTimeout(() => { this.copied = ''; }, 2000);
    } catch {
      this.copied = '';
      this.refused = link;
    }
  }
}
