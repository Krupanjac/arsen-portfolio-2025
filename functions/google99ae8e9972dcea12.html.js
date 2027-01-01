// Proves to Google Search Console that the site is ours. Keep it: without it the site loses its
// verification. A function and not a file in public/, because Pages redirects *.html addresses.
export const onRequestGet = () => new Response('google-site-verification: google99ae8e9972dcea12.html', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
