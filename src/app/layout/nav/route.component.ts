import { AfterViewInit, Component, ElementRef, Inject, Input, NgZone, OnChanges, OnDestroy, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { profile } from '../../shared/relief';
import { Position, heightAt, land, placeAt, ridgePath, ridges, shareAt } from './route';

/**
 * The way down the page as a strip of land, one stretch per linked section. The hero's sun
 * comes up behind it when the nav lands and stands where the reader is; behind it the land is
 * lit. Press or drag along the land to travel: the links do the same for the keyboard.
 *
 * The nav moves the sun on every scroll event, so everything here writes to the DOM directly
 * and stays out of change detection.
 */
@Component({
  selector: 'app-route',
  standalone: true,
  template: `
    <svg class="far" viewBox="0 0 1000 100" preserveAspectRatio="none"><path [attr.d]="far" /></svg>
    <span class="way"><span class="sun"></span></span>
    <svg class="near" viewBox="0 0 1000 100" preserveAspectRatio="none">
      <path class="land" [attr.d]="near.land" />
      <path class="ridge" [attr.d]="near.ridge" />
    </svg>
    <svg class="near near--lit" viewBox="0 0 1000 100" preserveAspectRatio="none">
      <path class="land" [attr.d]="near.land" />
      <path class="ridge" [attr.d]="near.ridge" />
    </svg>
  `,
  styleUrls: ['./route.component.scss'],
  host: { 'aria-hidden': 'true' },
})
export class RouteComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input({ required: true }) stops!: number;

  /** Called outside the zone while the reader presses (`jump`) or drags along the land. */
  onTravel: ((place: { stretch: number; progress: number }, jump: boolean) => void) | null = null;

  near = { ridge: '', land: '' };
  /** A second range further back, for depth. */
  readonly far = land(profile('Cer', 49, 1 / 7).map((h) => 0.35 + h * 0.65));

  private ridges: number[][] = [];
  private widths: number[] = [];
  private pressedAt: number | null = null;
  private readonly isBrowser: boolean;

  constructor(private host: ElementRef<HTMLElement>, private zone: NgZone, @Inject(PLATFORM_ID) platformId: Object) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngOnChanges(): void {
    this.ridges = ridges(this.stops);
    this.widths = this.ridges.map(() => 1);
    this.near = this.draw();
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    const el = this.host.nativeElement;
    this.zone.runOutsideAngular(() => {
      el.addEventListener('pointerdown', this.onPress);
      el.addEventListener('pointermove', this.onDrag);
      el.addEventListener('pointerup', this.onRelease);
      el.addEventListener('pointercancel', this.onRelease);
    });
  }

  ngOnDestroy(): void {
    const el = this.host.nativeElement;
    el.removeEventListener('pointerdown', this.onPress);
    el.removeEventListener('pointermove', this.onDrag);
    el.removeEventListener('pointerup', this.onRelease);
    el.removeEventListener('pointercancel', this.onRelease);
  }

  /** Gives every stretch the width of its link and the space after it; equal ones without links. */
  fit(widths: number[]): void {
    const next = this.ridges.map((_, i) => widths[i] || 1);
    if (next.join() === this.widths.join()) return;
    this.widths = next;
    this.near = this.draw();
    const { ridge, land } = this.near;
    this.all('.near .ridge').forEach((path) => path.setAttribute('d', ridge));
    this.all('.near .land').forEach((path) => path.setAttribute('d', land));
  }

  walk({ stretch, progress }: Position): void {
    const style = this.host.nativeElement.style;
    style.setProperty('--at', shareAt(this.widths, stretch, progress).toFixed(4));
    style.setProperty('--height', heightAt(this.ridges[stretch], progress).toFixed(3));
  }

  private draw() {
    return { ridge: ridgePath(this.ridges, this.widths), land: land(this.ridges, this.widths) };
  }

  private all(selector: string) {
    return Array.from(this.host.nativeElement.querySelectorAll(selector));
  }

  private onPress = (event: PointerEvent) => {
    if (event.button !== 0) return;
    // No text selection and no lost focus while dragging.
    event.preventDefault();
    this.pressedAt = event.clientX;
    this.host.nativeElement.setPointerCapture(event.pointerId);
    this.travel(event, true);
  };

  private onDrag = (event: PointerEvent) => {
    if (this.pressedAt === null) return;
    // A hand is never quite still: a press only turns into a drag after a few pixels.
    if (!this.host.nativeElement.classList.contains('dragged') && Math.abs(event.clientX - this.pressedAt) < 4) return;
    this.host.nativeElement.classList.add('dragged');
    this.travel(event, false);
  };

  private onRelease = () => {
    this.pressedAt = null;
    this.host.nativeElement.classList.remove('dragged');
  };

  private travel(event: PointerEvent, jump: boolean): void {
    const { left, width } = this.host.nativeElement.getBoundingClientRect();
    if (width) this.onTravel?.(placeAt(this.widths, (event.clientX - left) / width), jump);
  }
}
