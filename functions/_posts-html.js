// The posts as plain HTML and as structured data, for whoever reads the page without running its
// scripts: most crawlers, link previews, and visitors with JavaScript off. Google runs the scripts
// and sees the real sections. Both say the same.

const SITE = 'https://krupanjac.dev/';

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const isLink = (url) => /^https:\/\/[^\s"'<>]+$/.test(url);

function list(json) {
  try {
    const value = JSON.parse(json ?? '[]');
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** Markdown down to its words: `[text](url)` becomes what `link` makes of it, other marks go. */
function words(line, link) {
  const parts = [];
  let last = 0;
  for (const m of line.matchAll(/!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g)) {
    parts.push(plain(line.slice(last, m.index)), link(m[1], m[2]));
    last = m.index + m[0].length;
  }
  return parts.concat(plain(line.slice(last))).join('').trim();

  function plain(text) {
    const bare = text.replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/, '').replace(/\*\*|__|`/g, '');
    return link === asText ? bare : escape(bare);
  }
}

const asText = (text) => text;
const asAnchor = (text, url) => (isLink(url) ? `<a href="${escape(url)}">${escape(text)}</a>` : escape(text));

const lines = (post) => (post.description ?? '').split(/\r?\n/).filter((line) => line.trim() && !/^\s*([-*_]\s*){3,}$/.test(line));

const month = (post) => (post.created_at ? new Date(post.created_at * 1000).toISOString().slice(0, 7) : '');

const article = (post) => `<article><h3>${escape(post.title)}</h3>${
  month(post) ? `<p><time>${month(post)}</time></p>` : ''}${
  lines(post).map((line) => `<p>${words(line, asAnchor)}</p>`).join('')}${
  list(post.tags).length ? `<p>${escape(list(post.tags).join(', '))}</p>` : ''}</article>`;

function graph(projects) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Projects by Arsen Đurđev',
    itemListElement: projects.map((post, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'CreativeWork',
        name: post.title,
        url: `${SITE}#projects`,
        description: lines(post).map((line) => words(line, asText)).filter(Boolean).join(' ').slice(0, 300),
        keywords: list(post.tags).join(', ') || undefined,
        image: list(post.images).find(isLink),
        dateCreated: month(post) || undefined,
        creator: { '@id': `${SITE}#arsen` },
      },
    })),
  };
}

const TITLES = { en: ['Projects', 'Work and education'], sr: ['Projekti', 'Rad i obrazovanje'] };

/** @param {object[]} posts rows of the posts table, newest first; their text is in English only */
export function postsHtml(posts, lang = 'en') {
  const projects = posts.filter((post) => post.category === 'project');
  const jobs = posts.filter((post) => post.category === 'experience');
  if (!projects.length && !jobs.length) return '';
  const section = (title, entries) => (entries.length ? `<section><h2>${title}</h2>${entries.map(article).join('')}</section>` : '');
  const data = JSON.stringify(graph(projects)).replace(/</g, '\\u003c');
  return `<noscript><div style="max-width:46rem;margin:0 auto;padding:2rem 1.25rem">${section(TITLES[lang][0], projects)}${section(TITLES[lang][1], jobs)}</div></noscript>${
    projects.length ? `<script type="application/ld+json">${data}</script>` : ''}`;
}
