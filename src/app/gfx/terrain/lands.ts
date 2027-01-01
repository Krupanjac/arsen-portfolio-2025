/**
 * The landscapes the river runs through, one after another, for ever. Each is a
 * row of numbers and a row of colours; over the last third of a stretch one
 * turns into the next. The same table makes the GLSL and answers the CPU.
 */
import { parseCssColor } from '../color';

/** Length of one landscape, and where the first begins: just behind the start. */
const LENGTH = 10.8;
const EDGE = 31.6;
const TURN = 0.66;

interface Land {
  /** --gfx-land-<name>: rock in shade, rock in light, strata, forest, leaf, blossom, meadow, reed, water. */
  name: string;
  colours: string;
  /** Height the snow starts at. */
  snow: number;
  /** How thickly trees stand, and the share of each kind up to and including it: conifer, spruce, leaf tree, cactus; the rest are boulders. */
  wood: number;
  kinds: [number, number, number, number];
  /** How far up the slopes green goes, against the Alps. */
  green: number;
  /** Height of the grass. */
  grass: number;
  /** Strength of the beds in the rock, and how far they lie tilted. */
  beds: number;
  tilt: number;
  /** What falls through the air: how many, how fast, how big, and its colours from the row above (or snow). */
  flakes: { count: number; fall: number; size: number; from: number; to: number };
  /** How much fog lies in it. */
  mist: number;
  /** What the sky's horizon is tinted with. */
  haze: [number, number, number];
}

// Keep the colours in step with the --gfx-land-* tokens in src/styles.scss.
export const LANDS: Land[] = [
  { name: 'alps', colours: '#4b4752 #a79d93 #8f6a5c #26472e #76893b #8aa04a #6f7d3c #b79f62 #0e4150',
    snow: 0.80, wood: 1, kinds: [0.40, 0.74, 0.93, 0.93], green: 0, grass: 1, beds: 0.34, tilt: 1,
    flakes: { count: 0, fall: 0.03, size: 1, from: 5, to: 5 }, mist: 0.9, haze: [1, 1, 1] },
  { name: 'autumn', colours: '#51463f #a8937c #8c6248 #4f4a24 #d68a1e #a8321a #a08a3c #c79a4c #17424a',
    snow: 9, wood: 1, kinds: [0.10, 0.20, 0.95, 0.95], green: 1.3, grass: 1.1, beds: 0.30, tilt: 1,
    flakes: { count: 90, fall: 0.045, size: 1.5, from: 4, to: 5 }, mist: 1.0, haze: [1.05, 0.98, 0.90] },
  { name: 'canyon', colours: '#6e4232 #c99a72 #a05a3e #86603f #5f7340 #93a05a #b98554 #c9a468 #1c5a58',
    snow: 9, wood: 0.30, kinds: [0, 0, 0.12, 0.72], green: -0.2, grass: 0.55, beds: 0.85, tilt: 0,
    flakes: { count: 110, fall: 0.004, size: 0.5, from: 7, to: 6 }, mist: 0.45, haze: [1.10, 0.97, 0.84] },
  { name: 'blossom', colours: '#55605a #b4b3a2 #5c7f4c #2f5a3c #f2a0c0 #fbe0ec #6a8f4a #b9b06a #12504e',
    snow: 9, wood: 1, kinds: [0.04, 0.10, 0.95, 0.95], green: 2.4, grass: 1, beds: 0.38, tilt: 0.7,
    flakes: { count: 220, fall: 0.035, size: 1.1, from: 4, to: 5 }, mist: 1.3, haze: [1.04, 0.97, 1.03] },
  { name: 'arctic', colours: '#3a4250 #8d98a6 #5e6b7c #2b3d40 #9fb0b4 #dfeaf2 #b9c6cf #a9a894 #0c3550',
    snow: -0.55, wood: 0.55, kinds: [0.50, 0.92, 0.92, 0.92], green: -0.5, grass: 0.45, beds: 0.30, tilt: 1,
    flakes: { count: 620, fall: 0.060, size: 0.9, from: -1, to: -1 }, mist: 1.0, haze: [0.95, 1, 1.06] },
];
export const TONES = 9;

const list = (pick: (land: Land) => number) => `float[${LANDS.length}](${LANDS.map((l) => pick(l).toFixed(3)).join(', ')})`;
const N = LANDS.length;

/** `Where` names two landscapes and how far the one has turned into the other. */
export const LANDS_GLSL = /* glsl */ `
struct Where { int a; int b; float f; };
Where whereAt(vec2 xz) {
  float s = (xz.y - ${EDGE.toFixed(2)}) / ${LENGTH.toFixed(2)} + 0.05 * sin(xz.x * 1.7 + xz.y * 0.6);
  int i = int(floor(s));
  int a = ((i % ${N}) + ${N}) % ${N};
  return Where(a, (a + 1) % ${N}, smoothstep(${TURN}, 1.0, s - floor(s)));
}
float share(Where w, int land) { return (w.a == land ? 1.0 - w.f : 0.0) + (w.b == land ? w.f : 0.0); }
#define TRAIT(T, w) mix(T[w.a], T[w.b], w.f)
const float SNOW[${N}] = ${list((l) => l.snow)};
const float WOOD[${N}] = ${list((l) => l.wood)};
const float GREEN[${N}] = ${list((l) => l.green)};
const float GRASS[${N}] = ${list((l) => l.grass)};
const float BEDS[${N}] = ${list((l) => l.beds)};
const float MIST[${N}] = ${list((l) => l.mist)};
const float TILT[${N}] = ${list((l) => l.tilt)};
const vec4 KINDS[${N}] = vec4[${N}](${LANDS.map((l) => `vec4(${l.kinds.map((k) => k.toFixed(3)).join(', ')})`).join(', ')});
// A plant belongs to one landscape or the other. 0 conifer, 1 spruce, 2 leaf tree, 3 cactus, 4 boulder.
int kindAt(vec2 xz, vec4 dice) {
  Where w = whereAt(xz);
  vec4 k = KINDS[dice.x < w.f ? w.b : w.a];
  return dice.w < k.x ? 0 : dice.w < k.y ? 1 : dice.w < k.z ? 2 : dice.w < k.w ? 3 : 4;
}
`;

/** The colours round a point, looked up once per pixel. */
export const LANDS_COLOUR = LANDS_GLSL + /* glsl */ `
uniform sampler2D uLands;
struct Land { Where w; vec3 rockLow, rockHigh, strata, forest, leaf, bloom, meadow, reed, water; } here;
vec3 tone(int k) { return mix(texelFetch(uLands, ivec2(k, here.w.a), 0).rgb, texelFetch(uLands, ivec2(k, here.w.b), 0).rgb, here.w.f); }
void landAt(vec2 xz) {
  here.w = whereAt(xz);
  here.rockLow = tone(0); here.rockHigh = tone(1); here.strata = tone(2);
  here.forest = tone(3); here.leaf = tone(4); here.bloom = tone(5);
  here.meadow = tone(6); here.reed = tone(7); here.water = tone(8);
}
`;

const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/** The same on the CPU: two landscapes and how far one has turned into the other. */
export function landAt(x: number, z: number): { a: number; b: number; f: number } {
  const s = (z - EDGE) / LENGTH + 0.05 * Math.sin(x * 1.7 + z * 0.6);
  const a = ((Math.floor(s) % N) + N) % N;
  return { a, b: (a + 1) % N, f: smooth(TURN, 1, s - Math.floor(s)) };
}

/** All the colours as sRGB bytes, a landscape a row, for a small texture. */
export function readLands(): Uint8Array {
  const style = getComputedStyle(document.documentElement);
  const out = new Uint8Array(N * TONES * 4);
  LANDS.forEach((land, row) => {
    const own = land.colours.split(' ');
    const token = style.getPropertyValue(`--gfx-land-${land.name}`).trim().split(/\s+/);
    own.forEach((fallback, k) => {
      const rgb = parseCssColor(token.length === TONES ? token[k] : fallback, parseCssColor(fallback));
      out.set([...rgb.map((c) => Math.round(c * 255)), 255], (row * TONES + k) * 4);
    });
  });
  return out;
}
