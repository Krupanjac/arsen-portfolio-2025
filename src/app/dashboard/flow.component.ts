import { Component, Input, OnChanges } from '@angular/core';
import { BAR, COLUMNS, Flow, FlowNode, Visit, WIDTH, curve, flow } from './flow';

/** The diagram of the Results tab: from where visitors came, through what they saw, to what they did. */
@Component({
  selector: 'app-flow',
  template: `
    <div class="scroll" tabindex="0" role="region" aria-label="Flow of visits">
      <svg [attr.viewBox]="'0 -30 ' + width + ' ' + (chart.height + 44)" role="group" aria-label="From the source of a visit to what was done">
        @for (column of columns; track column.title) { <text class="title" [attr.x]="column.x" y="-14">{{ column.title }}</text> }
        @for (link of chart.links; track $index) { <path [attr.d]="link.path" [attr.stroke-width]="link.width" /> }
        @for (link of lit; track $index) { <path class="lit" [attr.d]="link.path" [attr.stroke-width]="link.width" /> }
        @for (node of chart.nodes; track node.id) {
          <g tabindex="0" role="img" [attr.aria-label]="node.label + ', ' + node.n + ' of ' + visits.length + ' visits'"
             (pointerenter)="point(node)" (pointerleave)="point(null)" (focus)="point(node)" (blur)="point(null)">
            <rect class="area" [attr.x]="node.x" [attr.y]="node.y + node.height / 2 - area(node) / 2" width="150" [attr.height]="area(node)" />
            <rect [attr.x]="node.x" [attr.y]="node.y" [attr.width]="bar" [attr.height]="node.height" rx="2" />
            <text [attr.x]="node.x + bar + 7" [attr.y]="node.y + node.height / 2" dy="0.35em">{{ node.label }} <tspan>{{ count(node) }}</tspan></text>
          </g>
        }
      </svg>
    </div>
  `,
  styles: `
    .scroll { overflow-x: auto; }
    svg { display: block; width: 100%; min-width: 56rem; }
    path { fill: none; stroke: #7c3aed; opacity: 0.24; }
    .lit { opacity: 0.85; }
    rect { fill: #7c3aed; }
    .area { fill: transparent; }
    g { outline: none; cursor: default; }
    text { font-size: 14px; font-weight: 600; fill: var(--color-text); stroke: var(--color-bg-alt); stroke-width: 4px; stroke-linejoin: round; paint-order: stroke; }
    tspan, .title { font-weight: 400; fill: var(--color-text-muted); }
    .title { font-size: 13px; }
    g:focus-visible text { text-decoration: underline; }
  `,
})
export class FlowComponent implements OnChanges {
  @Input({ required: true }) visits: Visit[] = [];
  /** One visit whose way is lit, when the pointer isn't on a bar. */
  @Input() picked: Visit | null = null;

  readonly columns = COLUMNS;
  readonly width = WIDTH;
  readonly bar = BAR;
  chart: Flow = { nodes: [], links: [], height: 0 };
  lit: Array<{ path: string; width: number }> = [];
  private pointed: FlowNode | null = null;

  ngOnChanges() {
    this.chart = flow(this.visits);
    this.pointed = null;
    this.light();
  }

  point(node: FlowNode | null) {
    this.pointed = node;
    this.light();
  }

  area(node: FlowNode): number { return Math.max(22, node.height); }

  /** While a bar is pointed at, how many of its visits went through the others. */
  count(node: FlowNode): string {
    if (!this.pointed || this.pointed === node) return String(node.n);
    return `${Array.from(node.visits).filter((visit) => this.pointed!.visits.has(visit)).length} of ${node.n}`;
  }

  private light() {
    const on = this.pointed?.visits ?? (this.picked ? new Set([this.picked]) : null);
    this.lit = !on ? [] : this.chart.links.flatMap((link) => {
      const index = link.visits.findIndex((visit) => on.has(visit));
      if (index < 0) return [];
      const each = link.width / link.visits.length;
      const width = each * link.visits.filter((visit) => on.has(visit)).length;
      // Many start at the line's upper edge; one visit has its own place in it.
      const shift = (on.size === 1 ? index * each : 0) + width / 2 - link.width / 2;
      return [{ path: curve(link.x1, link.y1 + shift, link.x2, link.y2 + shift), width: Math.max(2, width) }];
    });
  }
}
