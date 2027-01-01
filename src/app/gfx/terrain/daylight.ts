/**
 * What time it is over the valley, and what that does to the light.
 *
 * The clock runs 0 midday, 0.5 sunset, 1 midnight, 1.5 sunrise, 2 midday again,
 * and only ever forward. The light theme lives just after 0 and the dark one
 * round 1, so switching theme lets the sun set, or the night pass and the sun
 * come up, always on its own side of the valley: it goes round the sky clockwise,
 * down ahead on the left, up again on the right. The moon has a path of its own.
 *
 * Colours are --gfx-* tokens. How strong each light is, and how far the exposure
 * opens up for it, are numbers here.
 */
import { parseCssColor, readThemeColor, srgbToLinear, type Rgb } from '../color';
import type { UniformValue } from '../shader';

type Hour = 'day' | 'dusk' | 'twilight' | 'night';
type Part = 'zenith' | 'horizon' | 'glow' | 'key';
type Vec3 = [number, number, number];

// Keep in step with the --gfx-* tokens in src/styles.scss.
const LIGHT: Record<Hour, Record<Part, string>> = {
  day: { zenith: '#2c74d6', horizon: '#b4d8f5', glow: '#ffe6c2', key: '#fff0d6' },
  dusk: { zenith: '#2b2f74', horizon: '#c0788f', glow: '#ff8f54', key: '#ff9a58' },
  twilight: { zenith: '#15235f', horizon: '#6c7cc0', glow: '#ff9e7a', key: '#c9b6e8' },
  night: { zenith: '#0a1130', horizon: '#2c3a78', glow: '#6a52d6', key: '#a9c4ff' },
};
const MATERIAL: Record<string, [string, string]> = {
  uSnow: ['--gfx-snow', '#f3f6fc'],
  uBark: ['--gfx-bark', '#4f3c2f'],
  uWood: ['--gfx-wood', '#85593a'],
  uRoof: ['--gfx-roof', '#3c343a'],
  uFur: ['--gfx-fur', '#8f6340'],
  uLamp: ['--gfx-lamp', '#ffae52'],
  uAurora: ['--gfx-aurora', '#46dcb8'],
  uPlume: ['--gfx-plume', '#5b4230'],
  uQuill: ['--gfx-quill', '#2e2320'],
  uBill: ['--gfx-bill', '#e0a02c'],
  uLacquer: ['--gfx-lacquer', '#c2402a'],
};

/** When each of them is at its fullest. */
const TIMES: [Hour, number][] = [['day', 0.14], ['dusk', 0.48], ['twilight', 0.66], ['night', 0.90]];
/** Sky radiance and exposure, per hour. */
const SKY: Record<Hour, number> = { day: 1, dusk: 0.40, twilight: 0.15, night: 0.062 };
const EXPOSURE: Record<Hour, number> = { day: 0.74, dusk: 1.20, twilight: 2.0, night: 3.3 };

/** Bearings from +z, the way the camera flies, clockwise. Shadows are made for the first, and for two ahead. */
const HIGH = 2.51;
const SUNSET = -0.46;
const SUNRISE = 0.66;
const MOON = 0.40;
const EAST = 0.45;
const NOON_UP = 0.72;

/** Seconds a theme switch takes, and how slowly the day goes on after it. */
const SWITCH_S = 5.5;
const SETTLE_S = 150;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const step = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const scale = (c: Rgb, k: number): number[] => [c[0] * k, c[1] * k, c[2] * k];
const toward = (bearing: number, up: number): Vec3 =>
  [Math.sin(bearing) * Math.cos(up), Math.sin(up), Math.cos(bearing) * Math.cos(up)];
/** Shadow maps hold the height of the skyline as tan / (1 + tan). */
const skyline = (up: number) => { const t = Math.tan(Math.max(up, 0)); return t / (1 + t); };

/** Level unit vectors the bakes march along: one, and the two of the second map. */
const level = (bearing: number) => [Math.sin(bearing), Math.cos(bearing)];
export const HIGH_WAY = level(HIGH);
export const LOW_WAYS = [...level(SUNSET), ...level(EAST)];

export interface DaylightColours { light: Record<Hour, Record<Part, Rgb>>; material: Record<string, Rgb> }

export function readDaylight(): DaylightColours {
  const read = (name: string, fallback: string) => srgbToLinear(readThemeColor(name, parseCssColor(fallback)));
  const light = {} as DaylightColours['light'];
  for (const hour of Object.keys(LIGHT) as Hour[]) {
    light[hour] = {} as Record<Part, Rgb>;
    for (const part of Object.keys(LIGHT[hour]) as Part[]) light[hour][part] = read(`--gfx-${hour}-${part}`, LIGHT[hour][part]);
  }
  const material: Record<string, Rgb> = {};
  for (const [uniform, [name, fallback]] of Object.entries(MATERIAL)) material[uniform] = read(name, fallback);
  return { light, material };
}

/** The time of day on the page. A theme switch runs it forward to the next day or the next night. */
export class DayClock {
  /** Midday and midnight are whole numbers, even and odd. */
  private base: number;
  private from = 0;
  private left = 0;
  value: number;

  constructor(dark: boolean) {
    this.base = dark ? 1 : 0;
    this.value = this.rest;
  }

  /** Where the theme starts: a little after midday, a little before midnight. */
  private get rest(): number { return this.base + (this.base % 2 ? -0.04 : 0.03); }

  set(dark: boolean, now: boolean): void {
    if (dark !== (this.base % 2 === 1)) {
      this.base += 1;
      this.from = this.value;
      this.left = SWITCH_S;
    }
    if (now) {
      this.left = 0;
      this.value = this.rest;
    }
  }

  advance(delta: number): void {
    if (this.left > 0) {
      this.left = Math.max(0, this.left - delta);
      const k = this.left / SWITCH_S;
      this.value = lerp(this.rest, this.from, k * k);
    } else {
      // Then the day goes on, slower and slower: to late afternoon, with the sun in sight, or past midnight.
      const end = this.base + (this.base % 2 ? 0.12 : 0.30);
      this.value += (end - this.value) * (1 - Math.exp(-delta / SETTLE_S));
    }
  }
}

export interface Daylight { uniforms: Record<string, UniformValue>; low: Vec3; lowStrength: number; globe: Vec3 }

export function daylight(colours: DaylightColours, clock: number): Daylight {
  const c = ((clock % 2) + 2) % 2;
  // Morning is evening the other way round, but for where the sun is.
  const hour = c <= 1 ? c : 2 - c;
  let n = 0;
  while (n < TIMES.length - 2 && hour > TIMES[n + 1][1]) n++;
  const [a, t0] = TIMES[n], [b, t1] = TIMES[n + 1];
  const k = step(t0, t1, hour);
  const { light } = colours;
  // Brightness changes by factors, not by steps, so blend it that way.
  const ratio = (v: Record<Hour, number>) => v[a] * Math.pow(v[b] / v[a], k);
  const sky = ratio(SKY);
  const part = (name: Part) => scale(mix(light[a][name], light[b][name], k), sky);

  const sunUp = Math.max(-0.35, NOON_UP * Math.cos((Math.PI * hour) / 1.04));
  // Round by the left to where it sets, on below the horizon ahead, and up on the right.
  const west = step(0, 0.30, c), east = 1 - step(1.5, 1.97, c);
  const sunWay = c < 0.6 ? lerp(HIGH, SUNSET + 2 * Math.PI, west) + 0.12 * step(0.30, 0.6, c)
    : c < 1.4 ? lerp(SUNSET + 0.12, SUNRISE, step(0.6, 1.4, c)) : lerp(HIGH, SUNRISE, east);
  const sunDir = toward(sunWay, sunUp);
  const sun = 3.1 * (1 - step(0.50, 0.59, hour));

  const moonUp = lerp(-0.06, 0.43, step(0.60, 0.97, c)) + 0.16 * step(1, 1.45, c);
  const moonDir = toward(MOON - 0.10 * (1 - step(0.60, 0.97, c)) + 0.25 * step(1, 1.45, c), moonUp);
  const moon = 0.30 * step(0.68, 0.90, c) * (1 - step(1.18, 1.38, c));

  const isMoon = hour > 0.595;
  const body = isMoon ? moon : sun;
  const bodyKey = isMoon ? light.night.key : mix(light.day.key, light.dusk.key, step(0.16, 0.47, hour));
  // Once the sun is down, its afterglow still lights the peaks from across the sky.
  const fill = scale(mix(mix(light.dusk.glow, light.dusk.horizon, 0.45), light.night.key, step(0.58, 0.80, hour)),
    0.62 * step(0.34, 0.5, hour) * (1 - step(0.55, 0.84, hour)) + 0.075 * step(0.4, 0.7, hour));
  const high = scale(mix(light.day.key, light.dusk.key, step(0.22, 0.48, hour)), 3.1 * (1 - step(0.10, 0.46, hour)));
  const low = isMoon ? moon : 3.0 * step(0.20, 0.42, hour) * (1 - step(0.54, 0.59, hour));

  // The planet turns in the same light, seen from the side so that it always has its shadow.
  const turn = Math.floor(c) + step(0.42, 1, c % 1);
  const round = -0.95 + Math.PI * turn;
  return {
    low: isMoon ? moonDir : sunDir,
    lowStrength: isMoon ? moon * 3 : sun,
    globe: [Math.sin(round) * 0.95, 0.30, Math.cos(round) * 0.95],
    uniforms: {
      ...colours.material,
      uZenith: part('zenith'),
      uHorizon: part('horizon'),
      uGlow: part('glow'),
      uWarm: light.dusk.key,
      uAir: light.day.zenith,
      uGlowWay: [Math.sin(sunWay), Math.cos(sunWay)],
      uFillDir: toward(HIGH, 0.5),
      uKeyFill: fill,
      uBodyDir: isMoon ? moonDir : sunDir,
      uKeyBody: scale(bodyKey, body),
      uBodyLine: skyline(isMoon ? moonUp : sunUp),
      uBodyWay: isMoon ? [0, 0, 1] : c < 1 ? [1 - west, west, 0] : [1 - east, 0, east],
      uKeyHigh: high.map((v, i) => v + fill[i]),
      uKeyLow: scale(bodyKey, low),
      uDisc: isMoon ? 0 : 1,
      uMoonDir: moonDir,
      uMoon: step(0.62, 0.74, c) * (1 - step(1.26, 1.42, c)),
      uNight: step(0.60, 0.90, hour),
      uDay: 1 - step(0.25, 0.60, hour),
      // Least at midday, most at daybreak.
      uMist: lerp(0.70, 1, step(0.2, 0.5, hour)) + 0.5 * step(1.1, 1.45, c) * (1 - step(1.6, 1.95, c)),
      uLit: step(0.40, 0.60, hour),
      uExposure: ratio(EXPOSURE),
    },
  };
}
