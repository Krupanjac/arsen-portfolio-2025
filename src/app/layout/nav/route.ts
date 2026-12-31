import { profile } from '../../shared/relief';

/** Where one section starts, in viewport pixels. */
export interface SectionTop {
  id: string;
  top: number;
}

export interface Position {
  /** The section under the reading line, linked in the nav or not; null above the first one. */
  id: string | null;
  /** The stretch between two linked sections that the line is in. */
  stretch: number;
  /** How far along that stretch, 0 to 1. */
  progress: number;
}

/**
 * The reading line: the section it crosses is the current one, however tall or short it is.
 * It lies just below the header, and over the last half screen it glides down to the bottom
 * edge, or a short last section could never reach it.
 */
export function readingLine(header: number, viewport: number, scrollLeft: number): number {
  const rest = header + 40;
  const glide = viewport / 2;
  return scrollLeft >= glide ? rest : rest + (viewport - rest) * (1 - Math.max(scrollLeft, 0) / glide);
}

/**
 * The scroll position that puts the reading line on `y`, a height on the whole page: what
 * readingLine() does, solved the other way round.
 */
export function scrollFor(y: number, header: number, viewport: number, maxScroll: number): number {
  const rest = header + 40;
  const glide = viewport / 2;
  const beyond = y - (maxScroll - glide + rest);
  const scroll = beyond <= 0 ? y - rest : maxScroll - glide + beyond / (1 + (viewport - rest) / glide);
  return Math.min(Math.max(scroll, 0), maxScroll);
}

export function locate(sections: SectionTop[], linked: ReadonlyArray<string>, line: number, pageEnd: number): Position {
  const passed = (all: SectionTop[]) => all.filter(({ top }) => top <= line).length - 1;
  const stops = sections.filter(({ id }) => linked.includes(id));
  const at = passed(stops);
  const stretch = Math.max(linked.indexOf(stops[at]?.id), 0);
  const from = stops[at]?.top ?? 0;
  const to = stops[at + 1]?.top ?? pageEnd;
  return {
    id: sections[passed(sections)]?.id ?? null,
    stretch,
    progress: at < 0 || to <= from ? 0 : Math.min((line - from) / (to - from), 1),
  };
}

// The ridge ------------------------------------------------------------------

const STEPS = 16;

/** One cut through the ground in as many stretches as there are links; each starts at the height where the last one ended. */
export function ridges(count: number): number[][] {
  // Never down to the bar's edge, so there is land all the way; never quite to the top, where half the line would be cut off.
  const heights = profile('Krupanjac', count * STEPS + 1, 1 / 9).map((h) => 0.25 + h * 0.68);
  return Array.from({ length: count }, (_, i) => heights.slice(i * STEPS, (i + 1) * STEPS + 1));
}

/** The ridge as a line in a 1000 x 100 box, each stretch taking the share of the width that `widths` gives it. */
export function ridgePath(ridges: number[][], widths: number[]): string {
  const points = ridges.flatMap((heights, i) => heights.slice(i ? 1 : 0).map((h, at) => {
    const progress = (at + (i ? 1 : 0)) / (heights.length - 1);
    return `${+(shareAt(widths, i, progress) * 1000).toFixed(1)} ${Math.round(100 - h * 100)}`;
  }));
  return 'M' + points.join('L');
}

/** The ground under a ridge, down to well below the box: what is in the box covers what stands behind it. */
export function land(ridges: number[][] | number[], widths: number[] = [1]): string {
  const all = Array.isArray(ridges[0]) ? (ridges as number[][]) : [ridges as number[]];
  return `${ridgePath(all, widths)}V300H0Z`;
}

/** Where along the whole strip a place in one stretch is, 0 to 1. */
export function shareAt(widths: number[], stretch: number, progress: number): number {
  const before = widths.slice(0, stretch).reduce((sum, w) => sum + w, 0);
  return (before + widths[stretch] * progress) / widths.reduce((sum, w) => sum + w, 0);
}

/** The way back: which place a share of the strip is. */
export function placeAt(widths: number[], share: number): { stretch: number; progress: number } {
  let left = Math.min(Math.max(share, 0), 1) * widths.reduce((sum, w) => sum + w, 0);
  for (let stretch = 0; ; stretch++) {
    if (left <= widths[stretch] || stretch === widths.length - 1) return { stretch, progress: Math.min(left / widths[stretch], 1) };
    left -= widths[stretch];
  }
}

/** The height at `progress` along the ridge, for whatever walks on it. */
export function heightAt(heights: number[], progress: number): number {
  const x = progress * (heights.length - 1);
  const i = Math.min(Math.floor(x), heights.length - 2);
  return heights[i] + (heights[i + 1] - heights[i]) * (x - i);
}

/**
 * The ground the bar turns into: a skyline below the bar's lower edge, and the same skyline
 * risen past its upper one. In between, the peaks run ahead of the valleys.
 */
export function rise(seed: string): { low: string; high: string } {
  const heights = profile(seed, 61, 0.16);
  const outline = (y: (h: number) => number) =>
    `polygon(${heights.map((h, i) => `${+((i * 100) / (heights.length - 1)).toFixed(1)}% ${Math.round(y(h))}%`).join(',')},100% 102%,0% 102%)`;
  return { low: outline(() => 102), high: outline((h) => -4 - h * 230) };
}
