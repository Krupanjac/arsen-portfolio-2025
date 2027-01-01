import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, PLATFORM_ID, afterNextRender, inject } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { TerminalTypingDirective } from '../shared/terminal-typing.directive';

@Component({
  selector: 'app-site-rating',
  standalone: true,
  imports: [TranslateModule, TerminalTypingDirective],
  templateUrl: './site-rating.component.html',
  styleUrl: './site-rating.component.scss',
})
export class SiteRatingComponent {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private timer?: ReturnType<typeof setTimeout>;

  readonly stars = [1, 2, 3, 4, 5];
  visible = false;
  selected = 0;
  submitting = false;
  sent = false;
  failed = false;

  constructor() {
    afterNextRender(() => {
      if (!this.browser || this.hasRatedOrDismissed()) return;
      this.timer = setTimeout(() => { this.visible = true; }, 20_000);
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.timer));
  }

  rate(value: number) {
    this.selected = value;
    this.failed = false;
  }

  submit() {
    if (!this.browser || this.selected < 1 || this.submitting || this.sent) return;
    this.submitting = true;
    this.failed = false;
    this.http.post<void>('/api/rating', { rating: this.selected }).subscribe({
      next: () => {
        try { localStorage.setItem('site-rating-v1', 'rated'); } catch {}
        this.sent = true;
        this.submitting = false;
        this.timer = setTimeout(() => { this.visible = false; }, 5000);
      },
      error: () => {
        this.failed = true;
        this.submitting = false;
      },
    });
  }

  dismiss() {
    if (!this.browser || this.submitting) return;
    try { localStorage.setItem('site-rating-v1', 'dismissed'); } catch {}
    this.visible = false;
  }

  private hasRatedOrDismissed() {
    try { return localStorage.getItem('site-rating-v1') !== null; } catch { return false; }
  }
}
