/**
 * requestAnimationFrame driver.
 *
 * Owns the things every canvas on the page needs and nobody wants to write
 * twice: pausing when scrolled out of view, pausing when the tab is hidden,
 * honouring prefers-reduced-motion, and never letting a resumed loop see a
 * multi-second delta.
 *
 * Four independent reasons can stop it, each with its own flag so that one
 * source can never overrule another: the owner parked it (setActive), it is
 * occluded (setInView, from an IntersectionObserver), the document is hidden,
 * or the visitor is working in another window. It runs only while none of them
 * objects. Out of focus it still wakes for a moment when the page is scrolled
 * or pointed at, which a window can be without having the focus.
 */

/**
 * `resumed` is true on the first frame after a start or a pause; `deltaSeconds`
 * is 0 on that frame, and on every frame while the clock is frozen.
 */
export type FrameCallback = (
  elapsedSeconds: number,
  deltaSeconds: number,
  now: number,
  resumed: boolean,
) => void;

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Frames closer together than this are skipped while the card cannot keep up
 * with a fast display (see FramePacer). Up to 100 Hz that is none of them; a
 * faster display draws every second or third, between 60 and 85 fps.
 */
export const CAPPED_INTERVAL_MS = 9.5;

const TOUCHES = ['scroll', 'pointermove', 'resize'] as const;
/** How long a page out of focus keeps drawing after it was last touched. */
export const AWAKE_MS = 1200;

export class RenderLoop {
  private handle = 0;
  private running = false;
  private active = true;
  private inView = true;
  private visible = true;
  private focused = true;
  private sleep: ReturnType<typeof setTimeout> | null = null;
  private clockFrozen = false;
  private minIntervalMs = 0;
  private resumed = true;
  private lastNow = 0;
  private elapsed = 0;

  private readonly onVisibility = () => {
    this.visible = document.visibilityState === 'visible';
    this.sync();
  };

  // Focus that moved into a frame of this page has not left it: hasFocus() tells.
  private readonly onBlur = () => this.setFocused(document.hasFocus());
  private readonly onFocus = () => this.setFocused(true);

  private readonly onTouched = () => {
    if (this.focused && !this.sleep) return;
    this.setFocused(true);
    this.sleep = setTimeout(() => this.setFocused(document.hasFocus()), AWAKE_MS);
  };

  private setFocused(focused: boolean): void {
    if (this.sleep) clearTimeout(this.sleep);
    this.sleep = null;
    this.focused = focused;
    this.sync();
  }

  constructor(private readonly callback: FrameCallback) {}

  /** The owner's intent: false parks the loop whatever the observers say. */
  setActive(active: boolean): void {
    this.active = active;
    this.sync();
  }

  /** Occlusion, driven by an IntersectionObserver owned by the caller. */
  setInView(inView: boolean): void {
    this.inView = inView;
    this.sync();
  }

  /**
   * Stops the animation clock without stopping the frames: elapsed holds and
   * delta reads 0. Used under reduced motion, where frames still run to pick
   * up changes but nothing should move on its own.
   */
  setClockFrozen(frozen: boolean): void {
    this.clockFrozen = frozen;
  }

  /** Skip frames that come sooner than this after the last one; 0 draws every refresh. */
  setMinInterval(ms: number): void {
    this.minIntervalMs = ms;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('focus', this.onFocus);
    for (const type of TOUCHES) window.addEventListener(type, this.onTouched, { passive: true });
    this.visible = document.visibilityState === 'visible';
    this.sync();
  }

  stop(): void {
    this.running = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('focus', this.onFocus);
    for (const type of TOUCHES) window.removeEventListener(type, this.onTouched);
    if (this.sleep) clearTimeout(this.sleep);
    this.sleep = null;
    this.cancel();
  }

  get isRunning(): boolean {
    return this.running && this.active && this.inView && this.visible && this.focused;
  }

  private sync(): void {
    if (this.isRunning) {
      if (!this.handle) {
        this.resumed = true; // force a zero-delta frame on resume
        this.handle = requestAnimationFrame(this.tick);
      }
    } else {
      this.cancel();
    }
  }

  private cancel(): void {
    if (this.handle) {
      cancelAnimationFrame(this.handle);
      this.handle = 0;
    }
  }

  private readonly tick = (now: number) => {
    this.handle = requestAnimationFrame(this.tick);
    const resumed = this.resumed;
    // A clock that ran backwards is not "too soon": draw, or it would wait to catch up.
    if (!resumed && now >= this.lastNow && now - this.lastNow < this.minIntervalMs) return;
    this.resumed = false;
    // First frame after a resume: report no elapsed time rather than the gap.
    const delta = resumed || this.clockFrozen ? 0 : Math.max(0, (now - this.lastNow) / 1000);
    this.lastNow = now;
    // Clamp so a long hitch does not teleport an animation forward.
    this.elapsed += Math.min(delta, 1 / 15);
    this.callback(this.elapsed, delta, now, resumed);
  };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}
