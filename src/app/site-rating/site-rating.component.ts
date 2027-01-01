import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, ElementRef, PLATFORM_ID, ViewChild, afterNextRender, inject } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

type Aspect = 'overall' | 'design' | 'performance';
type Relationship = 'recruiter' | 'friend' | 'colleague' | 'online' | 'other' | 'prefer_not';

@Component({
  selector: 'app-site-rating',
  standalone: true,
  imports: [TranslateModule],
  templateUrl: './site-rating.component.html',
  styleUrl: './site-rating.component.scss',
})
export class SiteRatingComponent {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly http = inject(HttpClient);
  private hovering = false;
  private pinned = false;
  private suppressFocusOpen = false;

  @ViewChild('trigger') private trigger?: ElementRef<HTMLButtonElement>;

  readonly steps = [0, 1, 2];
  readonly relationships: Relationship[] = ['recruiter', 'friend', 'colleague', 'online', 'other', 'prefer_not'];
  open = false;
  step = 0;
  overall = 0;
  design: number | null = null;
  performance: number | null = null;
  relationship: Relationship | null = null;
  submitting = false;
  submitted = false;
  failed = false;

  constructor() {
    afterNextRender(() => {
      if (!this.browser) return;
      try {
        this.submitted = localStorage.getItem('site-feedback-v2') === 'complete'
          || localStorage.getItem('site-rating-v1') === 'rated';
      } catch {}
    });
  }

  get panelOpen() { return this.open || this.hovering || this.pinned; }

  onPointerEnter() { this.hovering = true; }

  onFocusIn() {
    if (this.suppressFocusOpen) {
      this.suppressFocusOpen = false;
      return;
    }
    this.hovering = true;
  }

  onPointerLeave() {
    this.hovering = false;
    if (!this.pinned) this.open = false;
  }

  onFocusOut(event: FocusEvent) {
    if (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget)) return;
    this.hovering = false;
    if (!this.pinned) this.open = false;
  }

  togglePanel() {
    this.pinned = !this.pinned;
    this.open = this.pinned;
  }

  closePanel() {
    this.pinned = false;
    this.hovering = false;
    this.open = false;
    this.suppressFocusOpen = true;
    this.trigger?.nativeElement.focus();
  }

  setRating(aspect: Aspect, event: Event) {
    const value = Number((event.target as HTMLInputElement).value);
    if (aspect === 'overall') this.overall = value;
    if (aspect === 'design') this.design = value;
    if (aspect === 'performance') this.performance = value;
    this.failed = false;
  }

  next() {
    if (this.step === 0 && this.overall === 0) return;
    this.step = Math.min(2, this.step + 1);
  }

  back() { this.step = Math.max(0, this.step - 1); }

  submit() {
    if (!this.browser || this.overall < 1 || this.submitting || this.submitted) return;
    this.submitting = true;
    this.failed = false;
    this.http.post<void>('/api/rating', {
      rating: this.overall,
      design: this.design,
      performance: this.performance,
      relationship: this.relationship,
    }).subscribe({
      next: () => {
        try { localStorage.setItem('site-feedback-v2', 'complete'); } catch {}
        this.submitted = true;
        this.submitting = false;
      },
      error: () => {
        this.failed = true;
        this.submitting = false;
      },
    });
  }
}
