import { Component, OnInit, OnDestroy, AfterViewInit, Inject, PLATFORM_ID, ViewEncapsulation, Input, Output, EventEmitter, NgZone } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { TerminalTypingDirective } from '../../shared/terminal-typing.directive';
import { HeroRenderComponent } from '../hero-render/hero-render.component';
import { TooltipDirective } from '../../shared/tooltip.directive';
import { TAKE_OFF_MS, takeOff } from './take-off';
import { LanguageService } from '../../language.service';

/** Browser only: callers check the platform first. */
function prefersReducedMotion(): boolean {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

@Component({
  selector: 'app-hero',
  standalone: true,
  imports: [CommonModule, TranslateModule, TerminalTypingDirective, HeroRenderComponent, TooltipDirective],
  templateUrl: './hero.component.html',
  styleUrls: ['./hero.component.scss'],
  encapsulation: ViewEncapsulation.None
})
export class HeroComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input() showOnlyBackground: boolean = false;
  @Output() openResumeModal = new EventEmitter<void>();
  private originalName = 'Đurđev';
  private readonly pendingRestores = new Set<number>();
  private lastScrambleIndex = -1;
  private scrambleIntervalId: any = null;
  showIndicator = true;
  private scrollHandler = () => {};
  private stopScroll = () => {};

  constructor(@Inject(PLATFORM_ID) private platformId: Object, private zone: NgZone, private language: LanguageService) {}

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    // Before the first check of the view, so the initial value lands in it.
    this.initIndicatorVisibility();
    // Name scramble. 2.6s apart: often enough to notice, rare enough that it
    // never competes with reading the name. Not at all under reduced motion.
    // Outside the zone: it only rewrites its own spans, so there is nothing
    // for change detection to find.
    if (prefersReducedMotion()) return;
    this.zone.runOutsideAngular(() => {
      this.scrambleIntervalId = setInterval(() => this.scramble(), 2600);
    });
  }

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.setupNameSpans();
  }

  ngOnDestroy(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    if (this.scrambleIntervalId !== null) {
      clearInterval(this.scrambleIntervalId);
    }
    this.pendingRestores.forEach((t) => clearTimeout(t));
    this.pendingRestores.clear();
    this.stopScroll();
  // remove scroll listener
  try { window.removeEventListener('scroll', this.scrollHandler, { passive: true } as any); } catch {}
  }

  /**
   * Name scramble.
   *
   * Rewritten from the original two-character version: at the old 2rem size a
   * pair of substituted glyphs plus a text cursor read as a glitch, but the
   * name is now set at up to 7.5rem and the same effect left the single most
   * important string on the page spelling something else, with two 8px-wide
   * white blocks sitting in the middle of it.
   *
   * One character, one substitution, ~110ms, no cursor. The name stays
   * readable through the whole cycle.
   */
  private scramble(): void {
    if (!isPlatformBrowser(this.platformId)) return;

    const container = document.getElementById('su_name');
    if (!container) return;
    if (!container.querySelector('span[data-index="0"]')) this.setupNameSpans();

    // Never touch the same glyph twice in a row — repeatedly flickering one
    // letter looks like a rendering fault rather than an intentional effect.
    const chars = Array.from(this.originalName);
    let index = Math.floor(Math.random() * chars.length);
    if (index === this.lastScrambleIndex && chars.length > 1) {
      index = (index + 1 + Math.floor(Math.random() * (chars.length - 1))) % chars.length;
    }
    this.lastScrambleIndex = index;

    const span = container.querySelector(
      `span[data-index="${index}"]`,
    ) as HTMLElement | null;
    if (!span) return;

    const symbols = '#%&@$*+=/\\<>';
    const original = chars[index];
    span.textContent = symbols[Math.floor(Math.random() * symbols.length)];
    span.classList.add('su-char--glitch');

    const restore = window.setTimeout(() => {
      span.textContent = original;
      span.classList.remove('su-char--glitch');
      this.pendingRestores.delete(restore);
    }, 110);
    this.pendingRestores.add(restore);
  }

  /** Splits the surname into per-character spans so one can be swapped alone. */
  private setupNameSpans(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const container = document.getElementById('su_name');
    if (!container) return;
    container.innerHTML = '';
    Array.from(this.originalName).forEach((ch, idx) => {
      const span = document.createElement('span');
      span.className = 'su-char';
      span.setAttribute('data-index', String(idx));
      span.textContent = ch;
      container.appendChild(span);
    });
  }

  private initIndicatorVisibility(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    // threshold: hide once user scrolls more than 60px from top of hero
  const threshold = 150; // px before fade-out
    // Registered outside the zone: a zone listener would run change detection
    // for the whole app on every scroll event. Re-enter only on a flip.
    this.scrollHandler = () => {
      const y = window.scrollY || 0;
      const shouldShow = y < threshold;
      if (shouldShow !== this.showIndicator) {
        this.zone.run(() => { this.showIndicator = shouldShow; });
      }
    };
    this.zone.runOutsideAngular(() => {
      try { window.addEventListener('scroll', this.scrollHandler, { passive: true }); } catch {}
    });
    // initial compute
    this.scrollHandler();
  }

  /** The scroll cue: a flight out while the scene is live, a short glide otherwise. */
  scrollToHome(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const target = document.getElementById('home');
    if (!target) return;
    const root = document.documentElement;
    // Past the page's own scroll-behavior: smooth, which would ease every step once more.
    const go = (top: number) => window.scrollTo({ top, behavior: 'instant' });
    const startY = window.scrollY;
    const end = () => Math.max(target.getBoundingClientRect().top + window.scrollY, 0);
    const flight = root.classList.contains('has-flight');
    // Reduced motion: go straight there, unless the visitor set the scene going.
    if (Math.abs(end() - startY) < 2 || (!flight && prefersReducedMotion())) {
      go(end());
      this.language.mark('#home');
      return;
    }
    const duration = flight ? TAKE_OFF_MS : 600;
    const way = flight ? takeOff : (ms: number) => 1 - Math.pow(1 - Math.min(ms / duration, 1), 3);

    // Every frame is a scrollTo and nothing Angular renders, so the animation
    // stays out of the zone instead of running change detection per frame.
    this.zone.runOutsideAngular(() => {
      this.stopScroll();
      const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
      let frame = 0;
      this.stopScroll = () => {
        cancelAnimationFrame(frame);
        for (const type of inputs) window.removeEventListener(type, this.stopScroll);
        root.classList.remove('taking-off');
        this.stopScroll = () => {};
      };
      // Whoever reaches for the page has it back.
      for (const type of inputs) window.addEventListener(type, this.stopScroll, { passive: true });
      root.classList.toggle('taking-off', flight);
      const startTime = performance.now();
      const step = (now: number) => {
        const elapsed = Math.max(now - startTime, 8);
        go(startY + (end() - startY) * way(elapsed));
        if (elapsed < duration) {
          frame = requestAnimationFrame(step);
          return;
        }
        this.stopScroll();
        this.language.mark('#home');
      };
      frame = requestAnimationFrame(step);
    });
  }
}
