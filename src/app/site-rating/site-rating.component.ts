import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, NgZone, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

const STORAGE_KEY = 'feedback';
/** Reading time below the hero before the chat opens by itself. */
const OPENS_AFTER_S = 15;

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
  // Five peaks of one ridge, each over its number: the land, its sides away from the light, the snow.
  readonly ridge = 'M0 72V66L13 62L18 60L28 55L37 58L44 58L56 62L69 56L74 54L84 45L93 50L100 51L112 57L125 48L130 46L140 34L149 41L156 42L168 51L181 40L186 36L196 21L205 30L212 32L224 43L237 29L242 24L252 5L261 22L268 26L280 46V72Z';
  readonly shade = 'M28 55L37 58L44 58L56 62V72H36L31 67L35 63ZM84 45L93 50L100 51L112 57V72H92L87 64L91 57ZM140 34L149 41L156 42L168 51V72H148L143 61L147 51ZM196 21L205 30L212 32L224 43V72H204L199 57L203 44ZM252 5L261 22L268 26L280 46V72H260L255 52L259 35Z';
  readonly snow = 'M140 34L135 41L137 39L140 43L143 39L145 41ZM196 21L189 31L193 28L196 33L199 28L203 31ZM252 5L243 18L249 14L252 20L255 14L261 18Z';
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
  /** Opened in this visit, by the visitor or by itself. */
  private touched = SiteRatingComponent.closed();
  answers: Array<number | string> = [];
  note = '';
  name = '';
  state: 'asking' | 'sending' | 'failed' | 'done' = SiteRatingComponent.answered() ? 'done' : 'asking';

  constructor() {
    if (this.state === 'done') return;
    const zone = inject(NgZone);
    // Once per visit, without taking the focus, and never over something the visitor has open.
    let seconds = 0;
    const timer = zone.runOutsideAngular(() => setInterval(() => {
      if (this.touched) return clearInterval(timer);
      if (!this.pastHero || document.hidden || ++seconds < OPENS_AFTER_S) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      zone.run(() => { this.open = this.touched = true; });
    }, 1000));
    const look = () => {
      const past = (document.getElementById('home')?.getBoundingClientRect().top ?? Infinity) < window.innerHeight / 2;
      if (past !== this.pastHero) zone.run(() => { this.pastHero = past; });
    };
    zone.runOutsideAngular(() => window.addEventListener('scroll', look, { passive: true }));
    inject(DestroyRef).onDestroy(() => { window.removeEventListener('scroll', look); clearInterval(timer); });
    look();
  }

  get current(): Question { return this.questions[this.answers.length]; }

  toggle() {
    this.open = !this.open;
    this.touched = true;
    // Closed is closed for the rest of the visit, a reload included.
    if (!this.open) try { sessionStorage.setItem(STORAGE_KEY, 'closed'); } catch {}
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

  private static closed(): boolean {
    try { return sessionStorage.getItem(STORAGE_KEY) !== null; } catch { return false; }
  }

  private static answered(): boolean {
    try { return localStorage.getItem(STORAGE_KEY) === 'sent'; } catch { return false; }
  }
}
