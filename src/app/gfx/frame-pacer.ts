/**
 * Every refresh of the display, or an even share of them.
 *
 * The browser already paces frames to the monitor. What is left to decide is
 * whether to draw on each refresh of a fast one: as long as the frames make it,
 * yes. When they keep missing, an even half of the refreshes looks steadier than
 * most of them at random, so the pace drops to that for a while and then tries
 * again, waiting longer each time it fails.
 */

/** Frames judged together, and how many of them may come late. */
const WINDOW = 90;
const MAX_LATE = 9;
/** A start or a return to the page is slow for reasons of its own. */
const SETTLE = 60;
const HOLD_MS = 15_000;
const HOLD_MAX_MS = 240_000;
/** Full pace for this long means the last failure was somebody else's. */
const FORGIVE_MS = 30_000;

export class FramePacer {
  private refresh = Number.NaN;
  private settle = SETTLE;
  private frames = 0;
  private late = 0;
  private hold = HOLD_MS;
  private next = HOLD_MS;
  private since = 0;
  private held = false;

  /** True while only a share of the refreshes should be drawn. */
  get capped(): boolean {
    return this.held;
  }

  /** The loop was paused. */
  resumed(): void {
    this.settle = SETTLE;
    this.frames = this.late = 0;
  }

  /** Feed the time between two frames drawn back to back. */
  update(ms: number): void {
    if (!(ms > 0)) return;
    this.since += ms;
    if (this.held) {
      if (this.since >= this.hold) this.change(false);
      return;
    }
    if (this.settle > 0) {
      this.settle--;
      return;
    }
    // A frame can be late but never early: follow the fast ones closely and the slow ones hardly.
    this.refresh = Number.isNaN(this.refresh) ? ms : this.refresh + (ms - this.refresh) * (ms < this.refresh ? 0.2 : 0.005);
    this.frames++;
    if (ms > this.refresh * 1.5) this.late++;
    if (this.late > MAX_LATE) {
      this.change(true);
      this.hold = this.next;
      this.next = Math.min(HOLD_MAX_MS, this.next * 2);
    } else if (this.frames >= WINDOW) {
      this.frames = this.late = 0;
      if (this.since > FORGIVE_MS) this.next = HOLD_MS;
    }
  }

  private change(held: boolean): void {
    this.held = held;
    this.since = 0;
    this.resumed();
    this.settle = 12;
  }
}
