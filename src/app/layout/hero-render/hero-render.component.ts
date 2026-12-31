import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Inject,
  Input,
  NgZone,
  OnDestroy,
  PLATFORM_ID,
  ViewChild,
  ElementRef,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { GpuSurfaceComponent } from '../../gfx/gpu-surface/gpu-surface.component';
import { FrameHudComponent } from '../../gfx/frame-hud/frame-hud.component';
import { HERO_TERRAIN_FRAGMENT } from '../../gfx/shaders/hero-terrain.frag';
import { CONTOUR_FIELD_FRAGMENT } from '../../gfx/shaders/contour-field.frag';
import { MotionPreference } from '../../gfx/motion-preference';
import { PlayStateService } from '../../play-state.service';
import { readThemeColor, srgbToLinear, type Rgb } from '../../gfx/color';
import { readPalette, type PaletteUniforms } from '../../gfx/palette';
import type { FrameStats, GpuCapabilities } from '../../gfx/shader-surface';
import type { UniformValue } from '../../gfx/shader';

const ACCENT_FALLBACK: Rgb = [0.55, 0.36, 0.96];

/**
 * Where on its flight the camera starts, in seconds: over the lakes, with the
 * sun up. public/stage/*.webp are this exact frame, so the scene fades in over
 * its own picture. Change one, and `npm run render:stage` makes the other.
 */
export const SCENE_START_S = 60;

/** The scene waits for an idle moment, but not longer than this. */
const IDLE_TIMEOUT_MS = 2000;

/**
 * The hero background: a raymarched terrain driven by pointer and scroll,
 * with the frame-time HUD reading off the same timer that drives its dynamic
 * resolution.
 *
 * The HUD's play/pause control decides whether the scene moves. Until the
 * visitor uses it, prefers-reduced-motion does (see MotionPreference).
 * Paused, both surfaces hold their picture.
 *
 * The page never waits for any of it. A still of the scene is in the stylesheet
 * from the first paint; the terrain starts once the browser is idle, builds its
 * shader in the background and fades in over the still. Without WebGL2, or if
 * the shader fails to compile, the still simply stays.
 */
@Component({
  selector: 'app-hero-render',
  standalone: true,
  imports: [CommonModule, GpuSurfaceComponent, FrameHudComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hero-render.component.html',
  styleUrls: ['./hero-render.component.scss'],
})
export class HeroRenderComponent implements AfterViewInit, OnDestroy {
  @ViewChild('terrain') terrain?: GpuSurfaceComponent;
  @ViewChild('field') field?: GpuSurfaceComponent;

  /** Hides the HUD when the hero is used purely as a backdrop. */
  @Input() showHud = true;

  readonly fragmentSource = HERO_TERRAIN_FRAGMENT;
  readonly fieldSource = CONTOUR_FIELD_FRAGMENT;

  /** False holds both surfaces on their current frame. */
  motion = true;
  /** Motion is off only because the system asks for reduced motion; the HUD says so. */
  motionHeldBySystem = false;
  private readonly motionPreference: MotionPreference | null = null;

  stats: FrameStats | null = null;
  caps: GpuCapabilities | null = null;
  gpuName = '';
  failed = false;
  /** The terrain may start: the page has painted and gone idle. */
  started = false;
  /** The terrain has drawn its first frame and can cover the still. */
  presented = false;
  /** The field may start: the terrain is done setting up, or the page opened below it. */
  fieldStarted = false;
  private cancelIdle: (() => void) | null = null;

  private accent = srgbToLinear(ACCENT_FALLBACK);
  /** --gfx-* tokens as linear uniforms; re-read on every theme switch. */
  private palette: PaletteUniforms = readPalette(true);
  private theme = 1;

  // Pointer is stored as a target and chased by an exponential smoother in the
  // uniform provider — feeding raw pointer coordinates into a camera reads as
  // jitter at 60Hz, and mouse events do not arrive on frame boundaries anyway.
  private pointerTarget: [number, number] = [0, 0];
  private pointer: [number, number] = [0, 0];
  private scrollTarget = 0;
  private scroll = 0;
  /** Unbounded scroll in viewport heights — the field's parallax input. */
  private scrollVh = 0;
  /** scrollVh as the field last drew it; it holds while paused. */
  private fieldScroll = 0;
  fieldActive = false;

  private themeObserver: MutationObserver | null = null;
  /** The hero is near enough to the viewport for the terrain to run. */
  terrainActive = true;
  private readonly isBrowser: boolean;

  constructor(
    @Inject(PLATFORM_ID) platformId: Object,
    private zone: NgZone,
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
    readonly playState: PlayStateService,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
    if (this.isBrowser) {
      // Settled before the first render, so a surface that should start held
      // never draws a moving frame first.
      this.motionPreference = new MotionPreference(() => {
        this.syncMotion();
        this.cdr.markForCheck();
      });
      this.syncMotion();
    }
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    this.readTheme();
    // The page starts on inlined styles that lack the dark palette: read it again once the stylesheet is in.
    if (document.readyState !== 'complete') window.addEventListener('load', this.readTheme, { once: true });
    this.zone.runOutsideAngular(() => {
      window.addEventListener('pointermove', this.onPointerMove, { passive: true });
      window.addEventListener('pointerleave', this.onPointerLeave, { passive: true });
      window.addEventListener('scroll', this.onScroll, { passive: true });
      window.addEventListener('keydown', this.onKeyDown);
      this.onScroll();
      // A page opened part-way down starts from there rather than easing in,
      // and a paused one holds the right picture for it.
      this.scroll = this.scrollTarget;
      this.fieldScroll = this.scrollVh;
    });
    this.whenIdle(() => {
      this.started = true;
      // Opened part-way down: the field is what the visitor is looking at.
      if (this.fieldActive) this.startField();
    });
    // The theme toggle flips a data attribute on <html>; the shader needs to
    // hear about it without polling a computed style every frame.
    this.themeObserver = new MutationObserver(() => this.readTheme());
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
  }

  /** Runs `task` in the zone once the browser has nothing more urgent to do. */
  private whenIdle(task: () => void): void {
    this.cancelIdle?.();
    const run = () => {
      this.cancelIdle = null;
      this.zone.run(() => {
        task();
        this.cdr.markForCheck();
      });
    };
    this.zone.runOutsideAngular(() => {
      // Safari has no requestIdleCallback.
      if (typeof window.requestIdleCallback === 'function') {
        const handle = window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
        this.cancelIdle = () => window.cancelIdleCallback(handle);
      } else {
        const handle = window.setTimeout(run, 200);
        this.cancelIdle = () => window.clearTimeout(handle);
      }
    });
  }

  /** The terrain is on screen: fade it in, then let the field build its own shader. */
  onFirstFrame(): void {
    this.presented = true;
    if (!this.fieldStarted) this.whenIdle(() => this.startField());
    this.cdr.markForCheck();
  }

  private startField(): void {
    this.fieldStarted = true;
    this.cdr.markForCheck();
  }

  private readonly readTheme = (): void => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    this.theme = isDark ? 1 : 0;
    this.accent = srgbToLinear(readThemeColor('--color-accent', ACCENT_FALLBACK));
    this.palette = readPalette(isDark);
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    this.pointerTarget[0] = (event.clientX / window.innerWidth) * 2 - 1;
    this.pointerTarget[1] = (event.clientY / window.innerHeight) * -2 + 1;
  };

  private readonly onPointerLeave = () => {
    this.pointerTarget[0] = 0;
    this.pointerTarget[1] = 0;
  };

  private readonly onScroll = () => {
    const h = window.innerHeight || 1;
    const y = window.scrollY || 0;
    this.scrollTarget = Math.min(1, Math.max(0, y / h));

    // The canvas is fixed, so it stays behind every section below the hero.
    // Fade it into the page background as the reader leaves, then park the
    // loop entirely — a shader this heavy has no business running while
    // somebody is reading the experience timeline.
    this.scrollVh = y / h;
    const veil = Math.min(1, Math.max(0, (y - h * 0.35) / (h * 0.65)));
    this.host.nativeElement.style.setProperty('--stage-veil', veil.toFixed(3));

    const shouldRun = y < h * 1.35;
    if (shouldRun !== this.terrainActive) {
      this.terrainActive = shouldRun;
      this.terrain?.setActive(shouldRun);
    }

    // The field only exists where the veil does; below 1% it is invisible and
    // there is no reason to spend a frame on it.
    const fieldShouldRun = veil > 0.01;
    if (fieldShouldRun !== this.fieldActive) {
      this.fieldActive = fieldShouldRun;
      this.field?.setActive(fieldShouldRun);
      // Scrolled down before the terrain came up: it parks now, so its first
      // frame, which would have started the field, may be a long way off.
      if (fieldShouldRun && this.started && !this.fieldStarted) {
        this.zone.run(() => this.startField());
      }
    }
  };

  /**
   * Quality controls, active only in fullscreen (play) mode where the renderer
   * is the whole page: 1 / 2 / 3 pin the internal resolution at 50 / 75 / 100%,
   * A hands it back to the dynamic scaler. Handy for reading the HUD at a known
   * cost instead of a moving one.
   */
  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (!this.playState.isPlaying || !this.terrain) return;
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    switch (event.key) {
      case '1': this.terrain.setQualityLock(0.5); break;
      case '2': this.terrain.setQualityLock(0.75); break;
      case '3': this.terrain.setQualityLock(1); break;
      case 'a':
      case 'A':
      case '0': this.terrain.setQualityLock(null); break;
      case 'Escape':
        this.terrain.setQualityLock(null);
        this.zone.run(() => { this.playState.isPlaying = false; });
        break;
      default: return;
    }
  };

  /** The HUD's play/pause control. */
  toggleMotion(): void {
    this.motionPreference?.toggle();
    this.syncMotion();
  }

  private syncMotion(): void {
    const preference = this.motionPreference;
    if (!preference) return;
    this.motion = preference.enabled;
    this.motionHeldBySystem = preference.heldBySystem;
  }

  /**
   * Shared per-frame smoothing for inputs both layers consume.
   *
   * Paused, nothing advances: every input that moves the camera or the map
   * holds where it was, so the uniforms stop changing and the surfaces stop
   * redrawing (the paused surfaces' clocks hold too). A theme switch still
   * changes the palette and gets one fresh frame. Playing again picks up from
   * the held values, so nothing jumps.
   */
  private advance(delta: number): void {
    if (!this.motion) return;
    // Frame-rate independent smoothing: 1 - e^(-k·dt) rather than a fixed lerp
    // factor, so the camera feels identical at 60Hz and 144Hz.
    const k = delta > 0 ? 1 - Math.exp(-9 * delta) : 1;
    this.pointer[0] += (this.pointerTarget[0] - this.pointer[0]) * k;
    this.pointer[1] += (this.pointerTarget[1] - this.pointer[1]) * k;
    this.scroll += (this.scrollTarget - this.scroll) * k;
    this.fieldScroll = this.scrollVh;
  }

  readonly fieldUniforms = (elapsed: number, delta: number): Record<string, UniformValue> => {
    this.advance(delta);
    return {
      ...this.palette,
      uTime: elapsed,
      uMouse: this.pointer,
      uScroll: this.fieldScroll,
      uAccent: this.accent,
      uTheme: this.theme,
    };
  };

  readonly uniformProvider = (elapsed: number, delta: number): Record<string, UniformValue> => {
    this.advance(delta);

    return {
      ...this.palette,
      uTime: SCENE_START_S + elapsed,
      uMouse: this.pointer,
      uScroll: this.scroll,
      uAccent: this.accent,
      uTheme: this.theme,
      // Quality tracks the resolution scaler: when the scaler has already
      // dropped resolution the GPU is struggling, so shedding march steps too
      // recovers far more than pixels alone.
      uQuality: this.stats
        ? Math.min(1, Math.max(0, (this.stats.renderScale - 0.45) / 0.55))
        : 1,
    };
  };

  onStats(stats: FrameStats): void {
    this.stats = stats;
    this.cdr.markForCheck();
  }

  onReady(caps: GpuCapabilities, surface: GpuSurfaceComponent): void {
    this.caps = caps;
    // Read from the surface that emitted, not the @ViewChild: the surface sits
    // inside *ngIf and emits from its own ngAfterViewInit, before this
    // component's view query is populated — reading the query left the HUD
    // stuck on "detecting…".
    this.gpuName = surface.gpuName;
    this.cdr.markForCheck();
  }

  onFailed(error: Error): void {
    console.warn('[hero] falling back to static background:', error.message);
    this.failed = true;
    this.cdr.markForCheck();
  }

  readonly historyProvider = (out: Float32Array): number =>
    this.terrain?.frameHistory(out) ?? 0;

  ngOnDestroy(): void {
    if (!this.isBrowser) return;
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('load', this.readTheme);
    window.removeEventListener('keydown', this.onKeyDown);
    this.themeObserver?.disconnect();
    this.motionPreference?.dispose();
    this.cancelIdle?.();
  }
}
