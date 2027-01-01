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
import { CONTOUR_FIELD_FRAGMENT } from '../../gfx/shaders/contour-field.frag';
import { MotionPreference } from '../../gfx/motion-preference';
import { PlayStateService } from '../../play-state.service';
import { readThemeColor, srgbToLinear, type Rgb } from '../../gfx/color';
import { readPalette, type PaletteUniforms } from '../../gfx/palette';
import { DayClock } from '../../gfx/terrain/daylight';
import type { SceneFactory } from '../../gfx/shader-surface';
import type { UniformValue } from '../../gfx/shader';

const ACCENT_FALLBACK: Rgb = [0.55, 0.36, 0.96];

/**
 * Where the scene's clock starts, in seconds: it sets the camera's sway, the
 * clouds and the water. public/stage/*.webp are this exact frame, so the scene
 * fades in over its own picture. Change one, and `npm run render:stage` makes
 * the other.
 */
export const SCENE_START_S = 60;

/**
 * The empty stretch of page under the hero that the flight is scrolled through,
 * in viewport heights: up from the valley, through the clouds, to the planet.
 * It exists only while the scene is live and moving (see .hero-flight).
 */
const FLIGHT_VH = 2.2;
/** Without it, the ordinary hero scroll only gets the camera above the peaks. */
const SHORT_FLIGHT = 0.33;

/** The scene waits for an idle moment, but not longer than this. */
const IDLE_TIMEOUT_MS = 2000;

/**
 * The hero background: a flight up a river valley that answers the pointer and
 * the scroll.
 *
 * The scene moves unless the system asks for reduced motion (see
 * MotionPreference); then both surfaces hold their picture.
 *
 * The page never waits for any of it. A still of the scene is in the stylesheet
 * from the first paint; the terrain starts once the browser is idle, builds its
 * shader in the background and fades in over the still. Without WebGL2, or if
 * the shader fails to compile, the still simply stays.
 */
@Component({
  selector: 'app-hero-render',
  standalone: true,
  imports: [CommonModule, GpuSurfaceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hero-render.component.html',
  styleUrls: ['./hero-render.component.scss'],
})
export class HeroRenderComponent implements AfterViewInit, OnDestroy {
  @ViewChild('terrain') terrain?: GpuSurfaceComponent;
  @ViewChild('field') field?: GpuSurfaceComponent;

  /** Comes as a file of its own: nothing on the page waits for it. */
  terrainScene?: SceneFactory;
  readonly fieldSource = CONTOUR_FIELD_FRAGMENT;

  /** False holds both surfaces on their current frame. */
  motion = true;
  private readonly motionPreference: MotionPreference | null = null;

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
  /** The time of day in the valley, which the theme sets. */
  private readonly clock = new DayClock(true);

  // Pointer is stored as a target and chased by an exponential smoother in the
  // uniform provider — feeding raw pointer coordinates into a camera reads as
  // jitter at 60Hz, and mouse events do not arrive on frame boundaries anyway.
  private pointerTarget: [number, number] = [0, 0];
  private pointer: [number, number] = [0, 0];
  /** Progress of the flight, 0 in the valley to 1 in space. */
  private scrollTarget = 0;
  /** The stretch under the hero is laid out. */
  private flight = false;
  private scroll = 0;
  /** How fast the flight goes, in flights a second. */
  private speed = 0;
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
    this.whenIdle(async () => {
      try {
        this.terrainScene = (await import('../../gfx/terrain/terrain-scene')).createTerrainScene;
      } catch (error) {
        this.zone.run(() => this.onFailed(error as Error));
        return;
      }
      this.started = true;
      this.cdr.markForCheck();
      // Opened part-way down: the field is what the visitor is looking at.
      if (this.fieldActive) this.startField();
    });
    // The theme toggle flips a data attribute on <html>; the shader needs to
    // hear about it without polling a computed style every frame.
    this.themeObserver = new MutationObserver(() => {
      this.readTheme();
      this.onScroll();
    });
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
    this.onScroll();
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
    // Until there is a picture, or while it is held, there is no sunset to watch.
    this.clock.set(isDark, !this.presented || !this.motion);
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
    this.syncFlight(y, h);
    const hero = h * (this.flight ? 1 + FLIGHT_VH : 1);
    this.scrollTarget = Math.min(1, Math.max(0, y / hero)) * (this.flight ? 1 : SHORT_FLIGHT);

    // The canvas is fixed, so it stays behind every section below the hero.
    // Fade it into the page background as the reader leaves, then park the
    // loop entirely: nobody should pay for a picture they cannot see.
    this.scrollVh = y / h;
    // In the light theme that is from black to white: it has to be over by the
    // time the first section's dark text is up the page.
    const [lead, fade] = this.theme ? [0.65, 0.65] : [0.95, 0.30];
    const veil = Math.min(1, Math.max(0, (y - hero + h * lead) / (h * fade)));
    const host = this.host.nativeElement;
    host.style.setProperty('--stage-veil', veil.toFixed(3));
    host.classList.toggle('veiled', veil > 0.99);
    // Space is dark in both themes: what stands over it has to know.
    document.documentElement.classList.toggle('in-space', this.flight && this.scrollTarget > 0.56 && veil < 0.5);
    // The scrim is there for the hero copy and leaves with it: clouds should be bright.
    const copy = this.flight ? 1 - Math.min(1, Math.max(0, y / h - 0.45) / 0.4) : 1;
    host.style.setProperty('--stage-scrim', copy.toFixed(3));

    const shouldRun = y < hero + h * 0.35;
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
   * Adds or removes the stretch of page the flight needs. Only ever near the
   * top, where the change is below the fold: further down it would pull the
   * text out from under the reader.
   */
  private syncFlight(y: number, h: number): void {
    const wanted = this.presented && this.motion && !this.failed && !this.playState.isPlaying;
    if (wanted === this.flight || y > h * 0.3) return;
    this.flight = wanted;
    document.documentElement.classList.toggle('has-flight', wanted);
  }

  /**
   * Quality controls, active only in fullscreen (play) mode where the renderer
   * is the whole page: 1 / 2 / 3 pin the internal resolution at 50 / 75 / 100%,
   * A hands it back to the dynamic scaler. Handy for looking at a known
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

  private syncMotion(): void {
    const preference = this.motionPreference;
    if (!preference) return;
    // There is no pause button any more, so a pause remembered from when there was one is not kept.
    this.motion = !preference.heldBySystem;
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
    // factor, so the camera feels identical at 60Hz and 144Hz. The first frame
    // after a pause has no delta: it picks up where the picture was held.
    const k = delta > 0 ? 1 - Math.exp(-9 * delta) : this.presented ? 0 : 1;
    this.pointer[0] += (this.pointerTarget[0] - this.pointer[0]) * k;
    this.pointer[1] += (this.pointerTarget[1] - this.pointer[1]) * k;
    // Scrolling answers quicker than the mouse: a late camera feels stuck.
    const step = (this.scrollTarget - this.scroll) * (delta > 0 ? 1 - Math.exp(-18 * delta) : k);
    this.scroll += step;
    if (delta > 0) this.speed += (Math.abs(step) / delta - this.speed) * (1 - Math.exp(-20 * delta));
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
    if (this.motion) this.clock.advance(delta);

    return {
      ...this.palette,
      uTime: SCENE_START_S + elapsed,
      uMouse: this.pointer,
      uScroll: this.scroll,
      uAccent: this.accent,
      uClock: this.clock.value,
      uSpeed: this.speed < 0.01 ? 0 : this.speed,
    };
  };

  onFailed(error: Error): void {
    console.warn('[hero] falling back to static background:', error.message);
    this.failed = true;
    this.cdr.markForCheck();
  }

  ngOnDestroy(): void {
    if (!this.isBrowser) return;
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('load', this.readTheme);
    window.removeEventListener('keydown', this.onKeyDown);
    document.documentElement.classList.remove('has-flight', 'in-space');
    this.themeObserver?.disconnect();
    this.motionPreference?.dispose();
    this.cancelIdle?.();
  }
}
