import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, NgZone, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

const STORAGE_KEY = 'feedback';

type Scale = 'rating' | 'design' | 'performance';
interface Question { key: Scale | 'relationship' | 'note'; text: string; low?: string; high?: string }

/**
 * A few questions about the site, asked like a chat: one tap answers one and brings the next. The
 * bubble that opens it waits until the visitor has left the hero. Once sent, it is gone for good on this device. It lives in a
 * @defer block, so it only ever runs in the browser.
 */
@Component({
  selector: 'app-site-rating',
  imports: [FormsModule, TranslateModule],
  templateUrl: './site-rating.component.html',
  styleUrl: './site-rating.component.scss',
})
export class SiteRatingComponent {
  private readonly http = inject(HttpClient);
  private readonly translate = inject(TranslateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly scale = [1, 2, 3, 4, 5];
  readonly relationships = ['recruiter', 'friend', 'colleague', 'online', 'other', 'prefer_not'];
  readonly questions: readonly Question[] = [
    { key: 'rating', text: 'RATING.OVERALL', low: 'RATING.OVERALL_LOW', high: 'RATING.OVERALL_HIGH' },
    { key: 'design', text: 'RATING.DESIGN', low: 'RATING.DESIGN_LOW', high: 'RATING.DESIGN_HIGH' },
    { key: 'performance', text: 'RATING.PERFORMANCE', low: 'RATING.PERFORMANCE_LOW', high: 'RATING.PERFORMANCE_HIGH' },
    { key: 'relationship', text: 'RATING.RELATIONSHIP' },
    { key: 'note', text: 'RATING.NOTE' },
  ];

  /** The first section has come up to the middle of the window. */
  pastHero = false;
  open = false;
  answers: Array<number | string> = [];
  note = '';
  name = '';
  state: 'asking' | 'sending' | 'failed' | 'done' = SiteRatingComponent.answered() ? 'done' : 'asking';

  constructor() {
    if (this.state === 'done') return;
    const zone = inject(NgZone);
    const look = () => {
      const past = (document.getElementById('home')?.getBoundingClientRect().top ?? Infinity) < window.innerHeight / 2;
      if (past !== this.pastHero) zone.run(() => { this.pastHero = past; });
    };
    zone.runOutsideAngular(() => window.addEventListener('scroll', look, { passive: true }));
    inject(DestroyRef).onDestroy(() => window.removeEventListener('scroll', look));
    look();
  }

  get current(): Question { return this.questions[this.answers.length]; }

  toggle() {
    this.open = !this.open;
    this.focus(this.open ? '.answers button, textarea' : '.opener');
  }

  answer(value: number | string) {
    this.answers.push(value);
    this.focus('.answers button, textarea');
  }

  back() {
    this.answers.pop();
    this.state = 'asking';
    this.focus('.answers button');
  }

  send() {
    if (this.state === 'sending') return;
    this.state = 'sending';
    const [rating, design, performance, relationship] = this.answers;
    const lang = this.translate.getCurrentLang();
    this.http.post('/api/rating', { rating, design, performance, relationship, note: this.note, name: this.name, lang }).subscribe({
      next: () => {
        try { localStorage.setItem(STORAGE_KEY, 'sent'); } catch {}
        this.state = 'done';
      },
      error: () => { this.state = 'failed'; },
    });
  }

  /** After the next render: the control that was pressed may be gone by then. */
  private focus(selector: string) {
    setTimeout(() => {
      this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    });
  }

  private static answered(): boolean {
    try { return localStorage.getItem(STORAGE_KEY) === 'sent'; } catch { return false; }
  }
}
