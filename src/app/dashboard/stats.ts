/** GET /api/stats, and the arithmetic between it and the Overview. */
export interface Total { kind: string; name: string; n: number }
export interface Stats {
  from: string;
  to: string;
  /** The first day anything was counted. */
  since: string | null;
  daily: Array<{ day: string; visits: number; views: number }>;
  now: Total[];
  before: Total[];
}
/** A column of the chart: one day, or a week when the range is a year. */
export interface Column { from: string; to: string; visits: number; views: number }

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Every day of the range, the ones without a visit too; `size` days to a column, the last one complete. */
export function columns(stats: Stats, size: number): Column[] {
  const byDay = new Map(stats.daily.map((d) => [d.day, d]));
  const start = Date.parse(stats.from);
  const out: Column[] = [];
  for (let end = Date.parse(stats.to); end >= start; end -= size * DAY) {
    const column: Column = { from: iso(Math.max(start, end - (size - 1) * DAY)), to: iso(end), visits: 0, views: 0 };
    for (let t = Date.parse(column.from); t <= end; t += DAY) {
      const d = byDay.get(iso(t));
      column.visits += d?.visits ?? 0;
      column.views += d?.views ?? 0;
    }
    out.unshift(column);
  }
  return out;
}

/** Round steps from 0 to at least `max`, four at most. */
export function ticks(max: number): number[] {
  const rough = Math.max(max, 4) / 4;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * unit).find((s) => s >= rough && Number.isInteger(s)) ?? 10 * unit;
  const top = Math.ceil(Math.max(max, 1) / step) * step;
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}

export function total(totals: Total[], kind: string, name?: string): number {
  return totals.reduce((sum, t) => sum + (t.kind === kind && (name === undefined || t.name === name) ? t.n : 0), 0);
}
