import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { RELIEF_CELL, ReliefBand, relief } from './relief';

const COLS = 46;
const ROWS = 30;

/**
 * The survey sheet a seed text describes (see relief.ts), tinted with the --relief-*
 * tokens and lit from the top left. Decorative; it fills its box and crops like a photo.
 */
@Component({
  selector: 'app-relief',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.viewBox]="viewBox" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      @for (band of bands; track $index) {
        <path class="shade" [attr.d]="band.d" />
        <path class="light" [attr.d]="band.d" />
        <path [attr.d]="band.d" [style.fill]="tint(band.height)" />
      }
    </svg>
  `,
  styles: `
    :host { display: block; background: var(--relief-low); overflow: hidden; }
    svg { display: block; width: 100%; height: 100%; }
    /* Two offset copies under each band stand in for light and shadow on its edge. */
    .shade { fill: var(--relief-shade); transform: translate(1.6px, 2px); }
    .light { fill: var(--relief-light); transform: translate(-0.8px, -1px); }
  `,
})
export class ReliefComponent {
  readonly viewBox = `0 0 ${COLS * RELIEF_CELL} ${ROWS * RELIEF_CELL}`;
  bands: ReliefBand[] = [];

  @Input({ required: true }) set seed(value: string) {
    this.bands = relief(value, COLS, ROWS);
  }

  tint(height: number): string {
    return height < 0.5
      ? `color-mix(in oklab, var(--relief-mid) ${Math.round(height * 200)}%, var(--relief-low))`
      : `color-mix(in oklab, var(--relief-high) ${Math.round(height * 200 - 100)}%, var(--relief-mid))`;
  }
}
