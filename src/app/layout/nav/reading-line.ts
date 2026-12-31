/** Where one section starts, in viewport pixels. */
export interface SectionTop {
  id: string;
  top: number;
}

/**
 * The reading line: the section it crosses is the current one, however tall or short it is.
 * It rests a little way down the window, and over the last half screen it glides down to the
 * bottom edge, or a short last section could never reach it.
 */
export function readingLine(viewport: number, scrollLeft: number): number {
  const rest = viewport * 0.2 + 40;
  const glide = viewport / 2;
  return scrollLeft >= glide ? rest : rest + (viewport - rest) * (1 - Math.max(scrollLeft, 0) / glide);
}

/** The section under the line, or null above the first one. */
export function sectionAt(sections: SectionTop[], line: number): string | null {
  return sections.filter(({ top }) => top <= line).pop()?.id ?? null;
}
