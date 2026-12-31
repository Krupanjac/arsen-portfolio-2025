/** Where a word of the bar stands, seen from its place in the column. */
export interface Rest { x: number; y: number }

/** `path` and `name`: how much of the bar's lettering shows, and of the column's. One goes before the other comes. */
export interface Pose { x: number; y: number; path: number; name: number }

export const ease = (t: number) => { const c = Math.min(Math.max(t, 0), 1); return c * c * (3 - 2 * c); };

/**
 * Word number `i` on its way from the bar to the column, `t` from 0 to 1. First each takes a
 * step down, one more than the word before it, so they can close up to the left without
 * running over each other or over the name; `step` is the height of a stair. Once they are in the margin they drop to their lines.
 */
export function pose(rest: Rest, i: number, t: number, step: number): Pose {
  const stairs = Math.min(step * (i + 1), -rest.y) * ease(t / 0.36);
  const y = rest.y + stairs;
  return {
    x: rest.x * (1 - ease((t - 0.1) / 0.54)),
    y: y * (1 - ease((t - 0.5) / 0.5)),
    path: 1 - ease((t - 0.06) / 0.14),
    name: ease((t - 0.16) / 0.16),
  };
}
