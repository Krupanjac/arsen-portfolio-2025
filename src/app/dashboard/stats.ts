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
  /** Browsers on their first visit of a day, by the days since their last one; both periods. */
  visitors: Array<{ day: string; away: number; n: number }>;
  /** Browsers that did a thing at least once in the period; kind 'any' is any project, or any click. */
  unique: { now: Total[]; before: Total[] };
  /** Per day: visits, and how many times each outcome of the Results tab happened. */
  usage: Array<{ day: string; what: string; n: number }>;
}
/** A column of the chart: one day, or a week when the range is a year. */
export interface Column { from: string; to: string; visits: number; views: number; visitors: number }

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Every day of the range, the ones without a visit too; `size` days to a column, the last one complete. */
export function columns(stats: Stats, size: number): Column[] {
  const byDay = new Map(stats.daily.map((d) => [d.day, d]));
  const start = Date.parse(stats.from);
  const out: Column[] = [];
  for (let end = Date.parse(stats.to); end >= start; end -= size * DAY) {
    const column: Column = { from: iso(Math.max(start, end - (size - 1) * DAY)), to: iso(end), visits: 0, views: 0, visitors: 0 };
    for (let t = Date.parse(column.from); t <= end; t += DAY) {
      const d = byDay.get(iso(t));
      column.visits += d?.visits ?? 0;
      column.views += d?.views ?? 0;
    }
    column.visitors = visitors(stats, column.from, column.to);
    out.unshift(column);
  }
  return out;
}

/** Different browsers from one day to another: each counts on its first day there, when its last visit was before `from`. */
export function visitors(stats: Stats, from: string, to: string): number {
  return stats.visitors.reduce((sum, v) => sum + (v.day >= from && v.day <= to && v.away > (Date.parse(v.day) - Date.parse(from)) / DAY ? v.n : 0), 0);
}

/** The day `days` before another. */
export const back = (day: string, days: number) => iso(Date.parse(day) - days * DAY);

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
