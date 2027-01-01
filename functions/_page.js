// The page itself (/, /sr and /en), served with no-transform so that Cloudflare doesn't add its bot-detection
// script to it: the script uses deprecated browser APIs, which costs Lighthouse points. Bot Fight
// Mode itself stays on. no-transform also stops Cloudflare from compressing the page (27 kB would
// become 132), so it leaves here compressed: the runtime encodes the body to match the header.
//
// On the way out it also gets the projects and jobs for readers that don't run scripts
// (_posts-html.js). They go at the very end, outside the app's own root, so the page streams
// without waiting for the database and Angular never meets them.

import { postsHtml } from './_posts-html.js';

/** The page is complete without the posts, so a slow or missing database only costs these. */
const POSTS_TIMEOUT_MS = 1500;

async function readPosts(env, lang) {
  try {
    const query = env.PORTFOLIO.prepare(
      'SELECT title, description, tags, images, category, created_at FROM posts ORDER BY created_at DESC',
    ).all();
    const { results } = await Promise.race([
      query,
      new Promise((_, fail) => setTimeout(() => fail(new Error('timed out')), POSTS_TIMEOUT_MS)),
    ]);
    return postsHtml(results, lang);
  } catch (error) {
    console.error('Posts for the page:', error.message);
    return '';
  }
}

/** @param {string} path the page's file: / or the folder of a language */
export async function servePage({ request, env, next }, path) {
  const posts = readPosts(env, path === '/sr/' ? 'sr' : 'en');
  // Without this the folder would answer /sr with a redirect to /sr/.
  const page = await next(new Request(new URL(path, request.url), request));
  if (page.status !== 200 || !page.body) return page;

  const headers = new Headers(page.headers);
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate, no-transform');
  headers.append('Vary', 'Accept-Encoding');
  headers.delete('Content-Length');
  // It stands for the file alone: with it, a crawler would hear "not modified" after a post changed.
  headers.delete('ETag');
  // The address Cloudflare gives every project is a second copy of the site.
  if (new URL(request.url).hostname.endsWith('.pages.dev')) headers.set('X-Robots-Tag', 'noindex');

  // Cloudflare rewrites Accept-Encoding on the way in; the browser's own is in request.cf.
  const accepted = request.cf?.clientAcceptEncoding ?? request.headers.get('Accept-Encoding') ?? '';
  const encoding = ['br', 'gzip'].find((name) => new RegExp(`\\b${name}\\b(?!\\s*;\\s*q=0(\\.0*)?(,|$))`).test(accepted));
  if (encoding) headers.set('Content-Encoding', encoding);

  const withPosts = new HTMLRewriter().on('body', {
    element(body) {
      body.onEndTag(async (end) => { end.before(await posts, { html: true }); });
    },
  });
  return withPosts.transform(new Response(page.body, { status: 200, headers }));
}
