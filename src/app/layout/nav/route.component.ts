import { Component, ElementRef, Input, OnChanges } from '@angular/core';
import { Position, heightAt, ridgePath, ridges } from './route';

/**
 * The way down the page as a ridge line, one stretch per linked section, with a marker that
 * walks it. The nav moves it on every scroll event, so both methods write to the DOM directly
 * and stay out of change detection.
 */
@Component({
  selector: 'app-route',
  standalone: true,
  template: `
    @for (path of paths; track $index) {
      <span class="stretch" [style.--i]="$index">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path [attr.d]="path" /></svg>
        <svg class="walked" viewBox="0 0 100 100" preserveAspectRatio="none"><path [attr.d]="path" /></svg>
        <span class="marker"></span>
      </span>
    }
  `,
  styleUrls: ['./route.component.scss'],
  host: { 'aria-hidden': 'true' },
})
export class RouteComponent implements OnChanges {
  @Input({ required: true }) stops!: number;

  paths: string[] = [];
  private ridges: number[][] = [];

  constructor(private host: ElementRef<HTMLElement>) {}

  ngOnChanges(): void {
    this.ridges = ridges(this.stops);
    this.paths = this.ridges.map(ridgePath);
  }

  /** Gives every stretch the width of its link and the space after it; equal ones without links. */
  fit(widths: number[]): void {
    this.stretches.forEach((el, i) => el.style.setProperty('flex-grow', String(widths[i] || 1)));
  }

  walk({ stretch, progress }: Position): void {
    this.stretches.forEach((el, i) => {
      const at = i < stretch ? 1 : i > stretch ? 0 : progress;
      el.style.setProperty('--at', at.toFixed(4));
      el.style.setProperty('--height', heightAt(this.ridges[i], at).toFixed(3));
      el.classList.toggle('here', i === stretch);
    });
  }

  private get stretches(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.stretch'));
  }
}
