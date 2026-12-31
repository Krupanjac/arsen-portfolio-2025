import { Component, AfterViewInit, ElementRef, OnDestroy, OnInit, NgZone, Inject, PLATFORM_ID, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { RouterModule } from '@angular/router';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LoginComponent } from '../../login/login.component';
import { DashboardComponent } from '../../dashboard/dashboard.component';
import { Position, locate, readingLine, rise, scrollFor } from './route';
import { RouteComponent } from './route.component';

@Component({
  selector: 'app-nav',
  standalone: true,
  // LoginComponent and DashboardComponent sit in @defer blocks: only the owner opens
  // them, and they bring forms, the numbers, the markdown editor and the ImageKit SDK along.
  imports: [RouterModule, CommonModule, TranslateModule, LoginComponent, DashboardComponent, RouteComponent],
  // No custom providers
  templateUrl: './nav.component.html',
  styleUrls: ['./nav.component.scss', './nav-change.scss', './nav-menu.scss']
})
export class NavComponent implements AfterViewInit, OnInit, OnDestroy {
  // Dashboard / auth state
  isDashboardOpen = false;
  isAuthenticated = false;
  username: string | null = null;
  isNavOpen = false;
  isLangLoading = false;
  activeId: string | null = null;
  private scrollAnimationId: number | null = null;
  private isUserInteracting = false;
  theme: 'light' | 'dark' = 'dark';
  /** Over the hero the nav is bare text on the renderer; past it, it becomes ground with a route on it. */
  pastHero = false;
  /** It has changed since the page loaded, so its new state may fade in under reduced motion. */
  changed = false;
  private navScrollListener: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;

  /**
   * Single source of truth for the section links. The template previously
   * repeated the same 40-utility anchor five times for desktop and five more
   * for mobile, so a change to one link silently diverged from the other nine.
   */
  readonly sections: ReadonlyArray<{ id: string; key: string }> = [
    { id: 'start', key: 'NAV.START' },
    { id: 'experience', key: 'NAV.EXPERIENCE' },
    { id: 'projects', key: 'NAV.PROJECTS' },
    { id: 'about', key: 'NAV.ABOUT' },
    { id: 'contact', key: 'NAV.CONTACT' },
  ];
  @ViewChild(RouteComponent) private route?: RouteComponent;
  /**
   * The skylines that rise one after another when the hero ends, named after the hills around
   * Krupanj. Each is a line of colour with ground right behind it.
   */
  readonly strata = ['Jagodnja', 'Boranja', 'Sokolske planine'].flatMap((hill, i) => [
    { ...rise(hill), wait: i * 120 },
    { ...rise(hill), wait: i * 120 + 28 },
  ]);
  private authListener: ((ev: Event) => void) | null = null;
  private keydownListener: ((ev: KeyboardEvent) => void) | null = null;
  private _savedScrollY = 0;
  private readonly isBrowser: boolean;

  toggleNav(): void {
    this.isNavOpen = !this.isNavOpen;
  }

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

  /**
   * When the logo is clicked: if we're already on the site root, force a full reload
   * to refresh the page. If not on root, navigate to root.
   */
  onLogoClick(event: Event) {
    if (event) {
      event.preventDefault();
      try { (event as any).stopImmediatePropagation(); } catch {}
    }
    if (typeof window === 'undefined' || typeof location === 'undefined') return;

    const currentPath = window.location.pathname || '/';
    // Normalize trailing slash
    const normalized = currentPath.endsWith('/') ? currentPath : currentPath;

    if (normalized === '/' || normalized === '') {
      // force a full reload
      window.location.reload();
    } else {
      // navigate to root via the router for single-page transition
      try {
        this.router.navigateByUrl('/');
      } catch {
        // fallback: assign href
        window.location.href = '/';
      }
    }
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    if (this.route) this.route.onTravel = (place, jump) => this.travelTo(place, jump);
    this.zone.runOutsideAngular(() => {
      requestAnimationFrame(() => this.onScroll());
      // Posts arrive and sections grow without anybody scrolling.
      this.resizeObserver = new ResizeObserver(() => {
        this.placeLinks();
        this.onScroll();
      });
      this.resizeObserver.observe(document.body);
      // Its size follows the language and the font.
      const links = this.host.nativeElement.querySelector('.nav__links');
      if (links) this.resizeObserver.observe(links);
      // A page opened part-way down has its state before it may animate: the browser
      // restores the scroll position by the time everything is loaded.
      const arm = () => requestAnimationFrame(() => requestAnimationFrame(() => this.header?.classList.add('nav--armed')));
      if (document.readyState === 'complete') arm();
      else window.addEventListener('load', arm, { once: true });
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

    const gap = 8;
    const rectTop = el.getBoundingClientRect().top + window.scrollY;
    const targetY = Math.max(rectTop - this.headerHeight - gap, 0);

    this.animateScrollTo(targetY);
    // Optimistically set active state
    this.activeId = id;
    try { history.replaceState(null, '', `#${id}`); } catch {}
  }

  // Mobile navigation: scroll and close mobile menu with slight delay
  onNavigateMobile(event: Event, id: string) {
    if (event) { event.preventDefault(); }
    this.toggleNav();
    // The link goes away with the menu; the button that opened it stays.
    this.host.nativeElement.querySelector<HTMLElement>('[aria-controls="mobile-nav"]')?.focus({ preventScroll: true });
    const closeDelay = 250; // allow dropdown close animation (ms)
    setTimeout(() => this.onNavigate(event, id), closeDelay);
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

  private get header(): HTMLElement | null {
    return this.host.nativeElement.querySelector('header');
  }

  private get headerHeight(): number {
    return this.header?.offsetHeight ?? 0;
  }

  /** Runs outside the zone. Reads first, then writes, so a scroll event costs no extra layout. */
  private onScroll(): void {
    // The dashboard pins the page with position: fixed, which reads as scrollY 0.
    if (document.body.classList.contains('modal-open')) return;

    const past = this.isPastHero();
    const position = this.locateReader();
    // On the way to a clicked link that link stays marked, not everything it passes.
    const linked = this.sections.some(({ id }) => id === position?.id);
    const activeId = this.scrollAnimationId !== null || !position ? this.activeId : linked ? position.id : null;

    if (past !== this.pastHero || activeId !== this.activeId) {
      this.zone.run(() => {
        this.changed ||= past !== this.pastHero && !!this.header?.classList.contains('nav--armed');
        this.pastHero = past;
        this.activeId = activeId;
      });
    }
    if (position) this.route?.walk(position);
  }

  /**
   * The hero ends for the nav where the name in it would run under the links. Coming back
   * takes 72px more, so the nav doesn't flip to and fro at the edge.
   */
  private isPastHero(): boolean {
    const y = window.scrollY || 0;
    if (y <= 24) return false;
    const name = document.querySelector('#start h1');
    const top = name ? name.getBoundingClientRect().top : window.innerHeight * 0.3 - y;
    return top < this.headerHeight + 56 + (this.pastHero ? 72 : 0);
  }

  private get sectionTops() {
    return Array.from(document.querySelectorAll('section[id]'), (el) => ({ id: el.id, top: el.getBoundingClientRect().top }));
  }

  /** A press on the ridge goes there, a drag keeps up with the pointer. Outside the zone, like the scrolling it causes. */
  private travelTo({ stretch, progress }: { stretch: number; progress: number }, jump: boolean): void {
    const y = window.scrollY || 0;
    const pageHeight = document.documentElement.scrollHeight;
    const stops = this.sectionTops.filter(({ id }) => this.sections.some((linked) => linked.id === id));
    const from = (stops[stretch]?.top ?? 0) + y;
    const to = stops[stretch + 1] ? stops[stretch + 1].top + y : pageHeight;
    const target = scrollFor(from + (to - from) * progress, this.headerHeight, window.innerHeight, pageHeight - window.innerHeight);
    if (jump) return this.animateScrollTo(target);
    if (this.scrollAnimationId !== null) cancelAnimationFrame(this.scrollAnimationId);
    this.scrollAnimationId = null;
    window.scrollTo({ top: target, behavior: 'instant' });
  }

  private locateReader(): Position | null {
    const sections = this.sectionTops;
    if (!sections.length) return null;
    const pageEnd = document.documentElement.scrollHeight - (window.scrollY || 0);
    const line = readingLine(this.headerHeight, window.innerHeight, pageEnd - window.innerHeight);
    return locate(sections, this.sections.map(({ id }) => id), line, pageEnd);
  }

  /**
   * Past the hero the links are the stops of the route: each gets an equal share of the free
   * width after it. They only move by a transform, so their own layout is never touched.
   */
  private placeLinks(): void {
    const links = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.nav__link'));
    const width = this.host.nativeElement.querySelector<HTMLElement>('.nav__route')?.clientWidth ?? 0;
    const widths = links.map((link) => link.offsetWidth);
    const space = Math.max(width - widths.reduce((sum, w) => sum + w, 0), 0) / links.length;
    links.forEach((link, i) => link.style.setProperty('--shift', `${Math.round(i * space)}px`));
    this.route?.fit(widths.map((w) => w && w + space));
  }

  ngOnDestroy(): void {
    if (this.navScrollListener) {
      window.removeEventListener('scroll', this.navScrollListener);
      window.removeEventListener('resize', this.navScrollListener);
      this.navScrollListener = null;
    }
    this.resizeObserver?.disconnect();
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