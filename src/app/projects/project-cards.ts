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
  /** null for the pinned ones, and for projects without a date, which come last. */
  year: number | null;
  /** The group at the top. Its projects aren't repeated under their years. */
  pinned?: boolean;
  /** One to three cards each. */
  rows: ProjectCard[][];
}

/** The pinned projects in their own order, then the rest newest first, grouped by year. */
export function projectYears(posts: BlogPost[]): ProjectYear[] {
  const years = new Map<number | null, ProjectCard[]>();
  const pinned = posts.filter((post) => post.pinned != null).sort((a, b) => a.pinned! - b.pinned!);
  for (const post of posts.filter((p) => p.pinned == null).sort((a, b) => (b.created_at || 0) - (a.created_at || 0))) {
    const year = post.created_at ? new Date(post.created_at * 1000).getFullYear() : null;
    years.set(year, [...(years.get(year) ?? []), toCard(post)]);
  }
  return [
    ...(pinned.length ? [{ year: null, pinned: true, rows: rows(pinned.map(toCard)) }] : []),
    ...[...years].map(([year, cards]) => ({ year, rows: rows(cards) })),
  ];
}

function toCard(post: BlogPost): ProjectCard {
  const cover = post.images?.[0] || null;
  return { post, cover, ratio: cover ? 16 / 9 : 1.6, summary: firstSentence(post.description) };
}

/** Three to a row, newest first; what is left over ends the year. */
function rows<T>(cards: T[]): T[][] {
  return Array.from({ length: Math.ceil(cards.length / 3) }, (_, i) => cards.slice(i * 3, i * 3 + 3));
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
