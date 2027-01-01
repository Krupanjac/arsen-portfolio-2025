/**
 * The colours that change with the theme, read from the `--gfx-*` custom
 * properties in src/styles.scss so the shaders and the page share one source of
 * colour. The valley's own colours do not: see terrain/daylight.ts.
 * Re-read on every theme switch; the shaders receive linear-space values.
 */
import { parseCssColor, readThemeColor, srgbToLinear, type Rgb } from './color';
import type { UniformValue } from './shader';

interface PaletteEntry {
  uniform: string;
  cssVar: string;
  /** sRGB fallbacks, used during prerender and if a token is missing. */
  light: string;
  dark: string;
}

// Keep in step with the --gfx-* tokens in src/styles.scss.
const ENTRIES: readonly PaletteEntry[] = [
  { uniform: 'uGlow',     cssVar: '--gfx-sky-glow',    light: '#f7b8d2', dark: '#f472b6' },
  { uniform: 'uInk',      cssVar: '--gfx-ink',         light: '#482268', dark: '#a78bfa' },
  { uniform: 'uInkAlt',   cssVar: '--gfx-ink-alt',     light: '#a23b72', dark: '#f9a8d4' },
];

export type PaletteUniforms = Record<string, UniformValue>;

/** Linear-space uniforms for every palette colour in the given theme. */
export function readPalette(dark: boolean): PaletteUniforms {
  const out: PaletteUniforms = {};
  for (const entry of ENTRIES) {
    const fallback: Rgb = parseCssColor(dark ? entry.dark : entry.light);
    out[entry.uniform] = srgbToLinear(readThemeColor(entry.cssVar, fallback));
  }
  return out;
}

/** The uniform names the palette provides, for shaders and tests. */
export const PALETTE_UNIFORMS: readonly string[] = ENTRIES.map((e) => e.uniform);
