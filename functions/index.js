// The page itself (/), served with no-transform so that Cloudflare doesn't add its bot-detection
// script to it: the script uses deprecated browser APIs, which costs Lighthouse points. Bot Fight
// Mode itself stays on. no-transform also stops Cloudflare from compressing the page (27 kB would
// become 132), so it leaves here compressed: the runtime encodes the body to match the header.
export async function onRequestGet({ request, next }) {
  const page = await next();
  if (page.status !== 200 || !page.body) return page;

  const headers = new Headers(page.headers);
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate, no-transform');
  headers.append('Vary', 'Accept-Encoding');
  headers.delete('Content-Length');

  // Cloudflare rewrites Accept-Encoding on the way in; the browser's own is in request.cf.
  const accepted = request.cf?.clientAcceptEncoding ?? request.headers.get('Accept-Encoding') ?? '';
  const encoding = ['br', 'gzip'].find((name) => new RegExp(`\\b${name}\\b(?!\\s*;\\s*q=0(\\.0*)?(,|$))`).test(accepted));
  if (encoding) headers.set('Content-Encoding', encoding);

  return new Response(page.body, { status: 200, headers });
}
