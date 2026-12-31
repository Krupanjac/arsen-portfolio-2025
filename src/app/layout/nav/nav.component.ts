import { Component, AfterViewInit, ElementRef, OnDestroy, OnInit, NgZone, Inject, PLATFORM_ID } from '@angular/core';
import { Router } from '@angular/router';
import { RouterModule } from '@angular/router';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LoginComponent } from '../../login/login.component';
import { DashboardComponent } from '../../dashboard/dashboard.component';
import { readingLine, sectionAt } from './reading-line';
import { ease, pose } from './fold';
import { MOTION_STORAGE_KEY } from '../../gfx/motion-preference';

@Component({
  selector: 'app-nav',
  standalone: true,
  // LoginComponent and DashboardComponent sit in @defer blocks: only the owner opens
  // them, and they bring forms, the numbers, the markdown editor and the ImageKit SDK along.
  imports: [RouterModule, CommonModule, TranslateModule, LoginComponent, DashboardComponent],
  // No custom providers
  templateUrl: './nav.component.html',
  styleUrls: ['./nav.component.scss', './nav-dock.scss']
})
export class NavComponent implements AfterViewInit, OnInit, OnDestroy {
  // Dashboard / auth state
  isDashboardOpen = false;
  isAuthenticated = false;
  username: string | null = null;
  isLangLoading = false;
  activeId: string | null = null;
  private scrollAnimationId: number | null = null;
  private isUserInteracting = false;
  theme: 'light' | 'dark' = 'dark';
  /** The column stands in the margin: the bar over the hero is gone. */
  docked = false;
  /** The headings inside each section that the column lists under it: the years. */
  marks: Record<string, ReadonlyArray<{ id: string; label: string }>> = {};
  activeMark: string | null = null;
  /** The scroll position where the bar has become the column. */
  private foldEnd = 0;
  private folding: Animation[] = [];
  /** Where a clicked link led. Near the end of the page two sections share the screen: there the click says which one. */
  private arrived: { id: string; y: number } | null = null;
  private navScrollListener: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;

  /**
   * Single source of truth for the section links. The template previously
   * repeated the same 40-utility anchor five times for desktop and five more
   * for mobile, so a change to one link silently diverged from the other nine.
   */
  readonly sections: ReadonlyArray<{ id: string; key: string }> = [
    { id: 'home', key: 'NAV.SKILLS' },
    { id: 'experience', key: 'NAV.EXPERIENCE' },
    { id: 'projects', key: 'NAV.PROJECTS' },
    { id: 'about', key: 'NAV.ABOUT' },
    { id: 'contact', key: 'NAV.CONTACT' },
  ];
  private authListener: ((ev: Event) => void) | null = null;
  private keydownListener: ((ev: KeyboardEvent) => void) | null = null;
  private _savedScrollY = 0;
  private readonly isBrowser: boolean;

  constructor(
    private translate: TranslateService,
    private router: Router,
    private zone: NgZone,
    private host: ElementRef<HTMLElement>,
    @Inject(PLATFORM_ID) platformId: Object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
    // Ensure a language is set at startup
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('lang') : null;
    const lang = stored || 'en';
    this.translate.use(lang);
    // Theme init
    if (typeof document !== 'undefined') {
      try {
        const storedTheme = localStorage.getItem('theme');
        // Default to dark for first-time visitors (unless user has a stored preference)
        this.theme = (storedTheme === 'light' || storedTheme === 'dark') ? storedTheme as any : 'dark';
        document.documentElement.setAttribute('data-theme', this.theme);
        // Persist the chosen default so subsequent visits remain consistent
        try { localStorage.setItem('theme', this.theme); } catch {}
      } catch {
        document.documentElement.setAttribute('data-theme', this.theme);
      }
    }
  }

  ngOnInit(): void {
    // check current session on init
    try { this.checkSession(); } catch {}
    if (this.isBrowser) {
      // Outside the zone: a listener registered inside it runs change detection for the
      // whole app on every scroll event (R8-7). It re-enters only when the nav's state or
      // the marked link changes; the walk along the ridge is written straight to the DOM.
      const listener = () => this.onScroll();
      this.navScrollListener = listener;
      this.zone.runOutsideAngular(() => {
        window.addEventListener('scroll', listener, { passive: true });
        window.addEventListener('resize', listener, { passive: true });
      });
      listener();
    }
  // listen for login events from embedded login component
  this.authListener = () => { try { this.checkSession(); } catch {} };
  try { window.addEventListener('auth:login', this.authListener); } catch {}
  }

  async onAuthClick() {
    this.isDashboardOpen = !this.isDashboardOpen;
    if (this.isDashboardOpen) {
      await this.checkSession();
  this.lockScroll();
  this.attachModalListeners();
    } else {
  this.unlockScroll();
  this.detachModalListeners();
    }
  }

  closeDashboard() {
    this.isDashboardOpen = false;
    this.unlockScroll();
    this.detachModalListeners();
  }

  private attachModalListeners() {
    try {
      this.keydownListener = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape' || ev.key === 'Esc') {
          this.closeDashboard();
        }
      };
      window.addEventListener('keydown', this.keydownListener);
    } catch {}
  }

  private detachModalListeners() {
    try {
      if (this.keydownListener) {
        window.removeEventListener('keydown', this.keydownListener);
        this.keydownListener = null;
      }
    } catch {}
  }

  async checkSession() {
    // During server-side rendering there's no window/global fetch base URL,
    // calling fetch with a relative path will throw. Skip session check on SSR.
    if (typeof window === 'undefined') {
      this.isAuthenticated = false;
      this.username = null;
      return;
    }

    try {
      const res = await fetch('/api/session', { credentials: 'include' });
      if (!res.ok) {
        this.isAuthenticated = false;
        this.username = null;
        return;
      }
      const data = await res.json();
      this.isAuthenticated = !!data?.authenticated;
      this.username = data?.username || null;
    } catch (e) {
      this.isAuthenticated = false;
      this.username = null;
    }
  }

  async onLogout() {
    try {
      await fetch('/api/logout', { method: 'POST', credentials: 'include' });
    } catch {}
    this.isAuthenticated = false;
    this.username = null;
    this.closeDashboard();
  }

  toggleTheme() {
    this.theme = this.theme === 'dark' ? 'light' : 'dark';
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', this.theme);
    }
    try { localStorage.setItem('theme', this.theme); } catch {}
  }

  /** The name is the way back up. */
  onLogoClick(event: Event) {
    event.preventDefault();
    this.animateScrollTo(0);
    try { history.replaceState(null, '', '/'); } catch {}
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    this.zone.runOutsideAngular(() => {
      const refresh = () => { this.readMarks(); this.fold(); this.onScroll(); };
      requestAnimationFrame(refresh);
      document.fonts?.ready.then(refresh);
      // Posts arrive and sections grow without anybody scrolling.
      this.resizeObserver = new ResizeObserver(refresh);
      this.resizeObserver.observe(document.body);
      this.host.nativeElement.querySelectorAll('.nav__index, .dock').forEach((el) => this.resizeObserver!.observe(el));
    });
  }

  // (initial placeholder ngOnDestroy removed; final version at bottom consolidates cleanup)

  setLang(lang: 'en' | 'sr') {
    const current = (this.translate as any).getCurrentLang ? (this.translate as any).getCurrentLang() : null;
    if (current === lang || this.isLangLoading) {
      return;
    }
    // Begin loading + enforce a minimum cooldown of 1s to avoid spam clicks breaking UI
    this.isLangLoading = true;
    const start = performance.now ? performance.now() : Date.now();
    const MIN_COOLDOWN = 1000; // ms
    const finish = () => {
      const end = performance.now ? performance.now() : Date.now();
      const elapsed = end - start;
      const remaining = Math.max(MIN_COOLDOWN - elapsed, 0);
      setTimeout(() => { this.isLangLoading = false; }, remaining);
    };

    this.translate.use(lang).subscribe({
      next: () => {
        try { localStorage.setItem('lang', lang); } catch {}
        // Same values as the boot script in index.html.
        document.documentElement.lang = lang === 'sr' ? 'sr-Latn' : 'en';
        finish();
      },
      error: () => {
        finish();
      }
    });
  }

  // Current language helper (falls back to stored/local default)
  get currentLang(): 'en' | 'sr' {
    const lang = (this.translate as any).currentLang ||
      ((this.translate as any).getCurrentLang ? (this.translate as any).getCurrentLang() : null) ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('lang') : null) || 'en';
    return (lang === 'sr' ? 'sr' : 'en');
  }

  // Toggle between en and sr using existing setLang method
  toggleLang() {
    const next = this.currentLang === 'en' ? 'sr' : 'en';
    this.setLang(next);
  }

  // Public handler for desktop navigation clicks
  onNavigate(event: Event, id: string) {
    if (event) {
      event.preventDefault();
      try { (event as any).stopImmediatePropagation(); } catch {}
    }
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const el = document.getElementById(id);
    if (!el) return;

    // A section brings its own space above the title; a year inside one needs some.
    const gap = el.tagName === 'SECTION' ? 0 : 48;
    const targetY = Math.max(el.getBoundingClientRect().top + window.scrollY - gap, 0);

    this.animateScrollTo(targetY);
    // Optimistically set active state
    const linked = this.sections.some((item) => item.id === id);
    if (linked) this.activeId = id;
    this.arrived = linked ? { id, y: Math.min(targetY, document.documentElement.scrollHeight - window.innerHeight) } : null;
    try { history.replaceState(null, '', `#${id}`); } catch {}
  }

  /**
   * Custom smooth scrolling using requestAnimationFrame for consistent speed
   * across browsers and fine-tuned easing.
   */
  private animateScrollTo(targetY: number) {
    if (!this.isBrowser) return;

    // Cancel any existing animation
    if (this.scrollAnimationId !== null) {
      cancelAnimationFrame(this.scrollAnimationId);
      this.scrollAnimationId = null;
    }

    const startY = window.scrollY;
    const distance = targetY - startY;
    // Reduced motion: go straight there instead of animating the page.
    const reducedMotion = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (Math.abs(distance) < 2 || reducedMotion) {
      window.scrollTo({ top: targetY, behavior: 'instant' });
      return;
    }

    // Duration scales gently with distance
    const absDist = Math.abs(distance);
    const minDuration = 400; // ms
    const maxDuration = 1200; // ms
    const duration = Math.min(maxDuration, Math.max(minDuration, absDist * 0.5));
    const startTime = performance.now();

    const easeInOutCubic = (t: number) => t < 0.5
      ? 4 * t * t * t
      : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const step = (now: number) => {
      if (this.isUserInteracting) { // abort if user starts scrolling manually
        this.scrollAnimationId = null;
        return;
      }
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = easeInOutCubic(progress);
      // Past the page's own scroll-behavior: smooth, which would ease every step once more.
      window.scrollTo({ top: startY + distance * eased, behavior: 'instant' });
      if (progress < 1) {
        this.scrollAnimationId = requestAnimationFrame(step);
      } else {
        this.scrollAnimationId = null;
        cleanup();
        this.onScroll();
      }
    };

    // Listen for user interrupt events to cancel animation
    const interruptEvents = ['wheel', 'touchstart', 'keydown'];
    const markInteracting = () => { this.isUserInteracting = true; cleanup(); };
    const cleanup = () => {
      interruptEvents.forEach(ev => window.removeEventListener(ev, markInteracting, { passive: true } as any));
    };

    // Every frame is a scrollTo and nothing Angular renders, so the animation
    // and its interrupt listeners stay out of the zone (R8-7).
    this.zone.runOutsideAngular(() => {
      interruptEvents.forEach(ev => window.addEventListener(ev, markInteracting, { passive: true }));
      this.isUserInteracting = false;
      this.scrollAnimationId = requestAnimationFrame(step);
    });
  }

  /** Runs outside the zone. */
  private onScroll(): void {
    // The dashboard pins the page with position: fixed, which reads as scrollY 0.
    if (document.body.classList.contains('modal-open')) return;

    const y = window.scrollY || 0;
    const moves = this.moves;
    if (moves !== this.folding.length > 0) this.fold();
    const docked = this.foldEnd > 0 && y >= this.foldEnd;
    // One set of words is on screen at a time: the bar's at rest, the column's once they leave.
    this.host.nativeElement.classList.toggle('out', moves ? y > 0 : docked);
    this.host.nativeElement.classList.toggle('still', !moves);
    this.host.nativeElement.classList.toggle('scrolled', y > 8);

    const pageHeight = document.documentElement.scrollHeight;
    const line = readingLine(window.innerHeight, pageHeight - y - window.innerHeight);
    const tops = Array.from(document.querySelectorAll('section[id]'), (el) => ({ id: el.id, top: el.getBoundingClientRect().top }));
    const at = sectionAt(tops, line);
    // The strip with the fullscreen button has no link: it counts with the section above it.
    const held = this.arrived && Math.abs(this.arrived.y - y) < 4 ? this.arrived.id : null;
    const id = held ?? (at === 'resume' ? 'home' : at);
    // On the way to a clicked link that link stays marked, not everything it passes.
    const activeId = this.scrollAnimationId !== null ? this.activeId : this.sections.some((item) => item.id === id) ? id! : null;
    const passed = (this.marks[activeId ?? ''] ?? []).filter((mark) => (document.getElementById(mark.id)?.getBoundingClientRect().top ?? Infinity) <= line);
    const activeMark = passed[passed.length - 1]?.id ?? null;

    if (docked !== this.docked || activeId !== this.activeId || activeMark !== this.activeMark) {
      this.zone.run(() => { this.docked = docked; this.activeId = activeId; this.activeMark = activeMark; });
    }
    this.placeTick();
  }

  /** The visitor's own choice on the frame panel wins over the system's setting. */
  private get moves(): boolean {
    let choice: string | null = null;
    try { choice = localStorage.getItem(MOTION_STORAGE_KEY); } catch {}
    return choice ? choice === 'on' : !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  /** The years, read off the page: their posts arrive after the nav does. */
  private readMarks(): void {
    const marks = Object.fromEntries(this.sections.map(({ id }) => [id,
      Array.from(document.querySelectorAll(`#${id} .rail-mark[id]`), (el) => ({ id: el.id, label: el.textContent?.trim() ?? '' }))]));
    if (JSON.stringify(marks) !== JSON.stringify(this.marks)) this.zone.run(() => { this.marks = marks; });
  }

  /**
   * Ties the bar over the hero to the scroll position: on the way down its words come down the
   * stairs into the margin, and the line beside them grows. All of it is done before the name
   * in the hero reaches the top.
   */
  private fold(): void {
    this.folding.forEach((animation) => animation.cancel());
    this.folding = [];
    this.foldEnd = 0;
    const all = (selector: string) => Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>(selector));
    const [column] = all('.nav');
    const words = all('.nav__word');
    const slots = all('.bar__word');
    const copy = document.querySelector('.hero-eyebrow');
    if (!column || !copy || !slots[0]?.offsetWidth || !words[0]?.offsetWidth) return;

    const y = document.body.classList.contains('modal-open') ? 0 : window.scrollY || 0;
    const copyTop = copy.getBoundingClientRect().top + y;
    this.foldEnd = Math.min(Math.max(copyTop - 90, 90), 260);
    // A short window leaves less room above the copy: lower stairs.
    const step = Math.min(Math.max((copyTop - this.foldEnd / 2 - 38) / 5, 17), 23);
    if (!this.moves) return;

    // On the compositor where the browser can, so the words don't trail the page by a frame.
    const Timeline = (window as any).ScrollTimeline;
    const timeline = Timeline && new Timeline({ source: document.documentElement });
    const tie = (el: HTMLElement, frame: (t: number) => Keyframe) => {
      const frames = Array.from({ length: 41 }, (_, k) => frame(k / 40));
      const animation = timeline
        ? el.animate(frames, { fill: 'both', timeline, rangeStart: '0px', rangeEnd: `${this.foldEnd}px` } as any)
        : el.animate(frames, { fill: 'both', duration: 1000 });
      if (!timeline) {
        animation.pause();
        const follow = () => {
          if (animation.playState === 'idle') return;
          animation.currentTime = Math.min(window.scrollY / this.foldEnd, 1) * 999;
          requestAnimationFrame(follow);
        };
        follow();
      }
      this.folding.push(animation);
    };
    const shift = (x: number, dy: number) => `translate(${x.toFixed(2)}px, ${dy.toFixed(2)}px)`;
    const middle = (box: DOMRect) => box.top + box.height / 2;
    const between = (t: number, from: number, to: number) => Math.min(Math.max((t - from) / (to - from), 0), 1);

    // Without the open section's years: they come long after the fold.
    const first = middle(words[0].getBoundingClientRect());
    const pitch = words[0].closest<HTMLElement>('.nav__link')!.offsetHeight;
    words.forEach((word, i) => {
      const from = slots[i].getBoundingClientRect();
      const rest = { x: from.left - word.getBoundingClientRect().left, y: middle(from) - first - i * pitch };
      tie(word, (t) => { const at = pose(rest, i, t, step); return { transform: shift(at.x, at.y) }; });
      tie(word.querySelector('.nav__name')!, (t) => ({ opacity: pose(rest, i, t, step).name }));
      tie(word.querySelector('.nav__path')!, (t) => ({ opacity: pose(rest, i, t, step).path }));
    });
    const [name] = all('.nav .nav__brand');
    const from = all('.bar .nav__brand')[0].getBoundingClientRect();
    const to = name.getBoundingClientRect();
    tie(name, (t) => ({ transform: shift((from.left - to.left) * (1 - ease(t / 0.35)), (middle(from) - middle(to)) * (1 - t)) }));
    // Too far for the buttons to travel: they go out at the top and come on again below.
    tie(all('.bar .nav__tools')[0], (t) => ({ opacity: 1 - between(t, 0, 0.4), visibility: t < 0.4 ? 'visible' : 'hidden' }));
    tie(all('.nav .nav__tools')[0], (t) => ({ opacity: between(t, 0.5, 1), visibility: t > 0.5 ? 'visible' : 'hidden' }));
    tie(all('.nav__rail')[0], (t) => ({ transform: `scaleY(${between(t, 0.35, 1).toFixed(3)})` }));
  }

  /** The tick on the line, beside what is being read: the year if there is one, or the section. On a phone, over the section. */
  private placeTick(): void {
    const find = (selector: string) => Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>(selector)).filter((el) => el.offsetHeight).pop();
    const at = find('.nav__index [aria-current]')?.getBoundingClientRect();
    if (at?.height) find('.nav__tick')!.style.transform = `translateY(${at.top + at.height / 2}px)`;

    const section = find('.dock__link[aria-current]');
    if (section?.offsetWidth) find('.dock__tick')!.style.transform = `translateX(${section.offsetLeft + 8}px) scaleX(${section.offsetWidth - 16})`;
    const year = find('.dock__mark[aria-current]');
    const years = year?.parentElement;
    if (year && years) years.scrollLeft = year.offsetLeft - (years.clientWidth - year.offsetWidth) / 2;
  }

  ngOnDestroy(): void {
    if (this.navScrollListener) {
      window.removeEventListener('scroll', this.navScrollListener);
      window.removeEventListener('resize', this.navScrollListener);
      this.navScrollListener = null;
    }
    this.resizeObserver?.disconnect();
    this.folding.forEach((animation) => animation.cancel());
    this.folding = [];
    if (this.scrollAnimationId !== null) {
      cancelAnimationFrame(this.scrollAnimationId);
      this.scrollAnimationId = null;
    }
  if (this.authListener) { try { window.removeEventListener('auth:login', this.authListener); } catch {} }
  }

  // Prevent background scrolling when a modal/dashboard is open.
  private lockScroll() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    try {
      this._savedScrollY = window.scrollY || window.pageYOffset || 0;
      // apply fixed positioning to body to prevent scroll and keep visual position
      document.body.style.top = `-${this._savedScrollY}px`;
      document.body.classList.add('modal-open');
    } catch {}
  }

  private unlockScroll() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    try {
      document.body.classList.remove('modal-open');
      // restore previous scroll position
      const y = this._savedScrollY || 0;
      document.body.style.top = '';
      window.scrollTo(0, y);
      this._savedScrollY = 0;
    } catch {}
  }
}