import { BlogPost } from '../blog.service';

export interface ProjectCard {
  post: BlogPost;
  /** First image, or null when the project has none (it gets a relief instead). */
  cover: string | null;
  /** Width over height of the cover: how wide its plate is. A guess until the cover answers. */
  ratio: number;
  /** One sentence on what the project is, taken from its description. */
  summary: string;
}

export interface ProjectYear {
  /** null for projects without a date; they come last. */
  year: number | null;
  /** One or two cards each. */
  rows: ProjectCard[][];
}

/** Projects newest first, grouped by year. */
export function projectYears(posts: BlogPost[]): ProjectYear[] {
  const years = new Map<number | null, ProjectCard[]>();
  for (const post of [...posts].sort((a, b) => (b.created_at || 0) - (a.created_at || 0))) {
    const year = post.created_at ? new Date(post.created_at * 1000).getFullYear() : null;
    const cover = post.images?.[0] || null;
    const card = { post, cover, ratio: cover ? 16 / 9 : 1.6, summary: firstSentence(post.description) };
    years.set(year, [...(years.get(year) ?? []), card]);
  }
  return [...years].map(([year, cards]) => ({ year, rows: rows(cards) }));
}

/**
 * Pairs and single projects take turns, so a full year of same-shaped screenshots
 * doesn't turn into a grid: 3 is 2+1, 4 is 1+2+1, 5 is 2+1+2.
 */
function rows<T>(cards: T[]): T[][] {
  const out: T[][] = [];
  let size = cards.length % 3 === 1 ? 1 : 2;
  for (let i = 0; i < cards.length; size = 3 - size) {
    out.push(cards.slice(i, i + size));
    i += size;
  }
  return out;
}

/**
 * The first full sentence of prose in a Markdown text. Headings, lists, tables, code and
 * lines that only label a link are skipped, and so is a paragraph that leads into a list
 * (it ends in a colon). Deliberately small: the real Markdown renderer loads with the viewer.
 */
export function firstSentence(markdown = ''): string {
  for (const block of markdown.replace(/```[\s\S]*?```/g, '').split(/\r?\n\s*\r?\n/)) {
    const text = block
      .split(/\r?\n/)
      .filter((line) => !/^\s*(#|[-*+]\s|\d+[.)]\s|>|\||[-*_]{3,}\s*$|[├└│])/.test(line))
      .map((line) => line.replace(/^\s*\*\*[^*]+:\*\*/, ''))
      .filter((line) => !/^\s*\[[^\]]*\]\([^)]*\)\s*$/.test(line))
      .join(' ')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*{1,3}|`)([^*`]+)\1/g, '$2')
      .replace(/\s+/g, ' ')
      .trim();
    const sentence = /^.+?[.!?](?=\s|$)/.exec(text)?.[0];
    if (sentence) return sentence;
  }
  return '';
}
