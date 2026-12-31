/**
 * A small piece of terrain drawn as a survey sheet: closed contour bands, lowest
 * first, to be stacked and tinted by elevation. The seed is the ground: the same
 * text always gives the same relief. Plain arithmetic, so it runs on the server too.
 */
export interface ReliefBand {
  /** SVG path of everything at or above this elevation. */
  d: string;
  /** Elevation of the band, 0 (lowest) to 1 (summit). */
  height: number;
}

/** Side of one grid cell in the path's own units. */
export const RELIEF_CELL = 10;

const LEVELS = 11;

export function relief(seed: string, cols = 46, rows = 30): ReliefBand[] {
  // One extra ring of nodes below every level closes each contour outside the visible sheet.
  const width = cols + 3;
  const heights = new Float64Array(width * (rows + 3)).fill(-1);
  const noise = seededNoise(seed);
  let min = Infinity;
  let max = -Infinity;
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= cols; x++) {
      const h = ground(noise, x / 15, y / 15);
      heights[(y + 1) * width + x + 1] = h;
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
  }
  for (let i = 0; i < heights.length; i++) {
    if (heights[i] !== -1) heights[i] = (heights[i] - min) / (max - min || 1);
  }

  const bands: ReliefBand[] = [];
  for (let i = 1; i <= LEVELS; i++) {
    const level = i / (LEVELS + 1);
    bands.push({ d: contour(heights, width, rows + 3, level), height: (i - 1) / (LEVELS - 1) });
  }
  return bands;
}

/** Heights, 0 to 1, along a straight cut through the ground of `seed`; `step` is how far apart they are taken. */
export function profile(seed: string, points: number, step = 0.09): number[] {
  const noise = seededNoise(seed);
  const heights = Array.from({ length: points }, (_, i) => ground(noise, i * step, 0.5));
  const min = Math.min(...heights);
  const max = Math.max(...heights);
  return heights.map((h) => (h - min) / (max - min || 1));
}

type Noise = (x: number, y: number) => number;

/** Value noise on an integer lattice, hashed with the seed. */
function seededNoise(seed: string): Noise {
  let s = 2166136261;
  for (let i = 0; i < seed.length; i++) s = Math.imul(s ^ seed.charCodeAt(i), 16777619);
  const at = (x: number, y: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ s;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = ease(x - xi);
    const v = ease(y - yi);
    const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * u;
    const bottom = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * u;
    return top + (bottom - top) * v;
  };
}

/** Four octaves over a warped domain, the same recipe as the page's contour shader. */
function ground(noise: Noise, x: number, y: number): number {
  const wx = x + (noise(x * 0.8 + 3.1, y * 0.8) - 0.5) * 1.3;
  const wy = y + (noise(x * 0.8, y * 0.8 + 7.7) - 0.5) * 1.3;
  let sum = 0;
  for (let octave = 0, amplitude = 1, scale = 1; octave < 4; octave++, amplitude *= 0.42, scale *= 2.05) {
    sum += amplitude * noise(wx * scale + octave * 17, wy * scale - octave * 9);
  }
  return sum;
}

// Cell edges: top, right, bottom, left. Each case lists edge pairs to join, always
// with the high ground on the left, so the segments chain into closed rings.
const [T, R, B, L] = [0, 1, 2, 3];
const CASES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [], [[L, T]], [[T, R]], [[L, R]], [[R, B]], [[L, T], [R, B]], [[T, B]], [[L, B]],
  [[B, L]], [[B, T]], [[T, R], [B, L]], [[B, R]], [[R, L]], [[R, T]], [[T, L]], [],
];

/** Marching squares at one level, its segments chained into smooth closed rings. */
function contour(heights: Float64Array, width: number, height: number, level: number): string {
  const next = new Map<number, number>();
  const points = new Map<number, [number, number]>();

  // A node owns the edge to its right (even key) and the edge below it (odd key).
  const crossing = (x: number, y: number, edge: number): number => {
    const vertical = edge === L || edge === R;
    const nx = edge === R ? x + 1 : x;
    const ny = edge === B ? y + 1 : y;
    const key = (ny * width + nx) * 2 + (vertical ? 1 : 0);
    if (!points.has(key)) {
      const a = heights[ny * width + nx];
      const b = vertical ? heights[(ny + 1) * width + nx] : heights[ny * width + nx + 1];
      const t = (level - a) / (b - a);
      points.set(key, [(nx - 1 + (vertical ? 0 : t)) * RELIEF_CELL, (ny - 1 + (vertical ? t : 0)) * RELIEF_CELL]);
    }
    return key;
  };

  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i = y * width + x;
      const which = (heights[i] >= level ? 1 : 0) | (heights[i + 1] >= level ? 2 : 0)
        | (heights[i + width + 1] >= level ? 4 : 0) | (heights[i + width] >= level ? 8 : 0);
      for (const [from, to] of CASES[which]) next.set(crossing(x, y, from), crossing(x, y, to));
    }
  }

  let d = '';
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue;
    const ring: Array<[number, number]> = [];
    for (let key: number | undefined = start; key !== undefined && next.has(key);) {
      ring.push(points.get(key)!);
      const following: number | undefined = next.get(key);
      next.delete(key);
      key = following;
    }
    d += smooth(ring);
  }
  return d;
}

/** The ring as quadratic curves through the midpoints of its sides. */
function smooth(ring: Array<[number, number]>): string {
  const mid = (a: [number, number], b: [number, number]) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  let d = `M${mid(ring[ring.length - 1], ring[0])}`;
  ring.forEach((p, i) => { d += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${mid(p, ring[(i + 1) % ring.length])}`; });
  return `${d}Z`;
}
