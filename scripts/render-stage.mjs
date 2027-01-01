#!/usr/bin/env node
// scripts/render-stage.mjs
// Renders the pictures of the hero's terrain that the site keeps as files, from the scene itself:
//
//   public/stage/hero-terrain.<theme>.webp             the stills the hero shows until WebGL is up
//   public/stage/portrait/hero-terrain.<theme>.webp    the same for portrait screens
//   public/share.jpg, public/share.sr.jpg              the picture link previews show, per language
//
// Usage: npm run render:stage [-- --out <dir>] [-- --chrome-flag=<flag>]
//   --out <dir>             write there instead of public/, to look before replacing anything
//   --chrome-flag=<flag>    passed on to Chrome (repeatable)
//
// It runs the app's own code in headless Chrome on the real GPU; a CPU rasteriser takes minutes.
// Chrome is CHROME_BIN, else the first install found in the usual places.

import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { QUIET_FLAGS, findChrome } from './chrome.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const TIMEOUT_S = 300;

const { values: options } = parseArgs({
  options: { out: { type: 'string' }, 'chrome-flag': { type: 'string', multiple: true } },
});
const out = resolve(options.out ?? PUBLIC);

const PICTURES = [
  ...['dark', 'light'].flatMap((theme) => [
    { file: `stage/hero-terrain.${theme}.webp`, theme, width: 2100, height: 900, quality: 0.74 },
    { file: `stage/portrait/hero-terrain.${theme}.webp`, theme, width: 640, height: 1000, quality: 0.74 },
  ]),
  { file: 'share.jpg', theme: 'light', width: 1200, height: 630, quality: 0.88, title: ['Arsen', 'Đurđev', 'Software engineer / graphics and web'] },
  { file: 'share.sr.jpg', theme: 'light', width: 1200, height: 630, quality: 0.88, title: ['Arsen', 'Đurđev', 'Softverski inženjer / grafika i veb'] },
];

/** What runs in the page. TerrainScene is the class the hero uses; the clock values are where its day starts in each theme. */
const PAGE = `
import { TerrainScene } from './src/app/gfx/terrain/terrain-scene';
import { DayClock } from './src/app/gfx/terrain/daylight';
import { readPalette } from './src/app/gfx/palette';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function picture({ file, theme, width, height, quality, title }) {
  document.documentElement.dataset.theme = theme;
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('no WebGL2 with float render targets');
  gl.getExtension('EXT_texture_filter_anisotropic');
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown GPU';
  const scene = new TerrainScene(gl, 8);
  while (!scene.prepare()) await wait(0);
  for (let i = 0; i < 500 && !scene.models; i++) await wait(20);
  if (!scene.models) throw new Error('models.bin did not load');
  const clock = new DayClock(theme === 'dark');
  clock.set(theme === 'dark', true);
  scene.draw({ uTime: 60, uMouse: [0, 0], uScroll: 0, ...readPalette(theme === 'dark'), uClock: clock.value }, width, height);
  if (gl.getError()) throw new Error('WebGL error while drawing ' + file);

  const sheet = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = sheet.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  if (title) lettering(ctx, width, height, title);
  const type = file.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
  const blob = await new Promise((done) => sheet.toBlob(done, type, quality));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  await fetch('/save?file=' + encodeURIComponent(file) + '&gpu=' + encodeURIComponent(gpu), { method: 'POST', body: blob });
}

/** The name over the picture, on a shade that keeps it readable. */
function lettering(ctx, width, height, [first, last, line]) {
  const shade = ctx.createLinearGradient(0, 0, width * 0.72, 0);
  shade.addColorStop(0, 'rgba(7, 8, 12, 0.78)');
  shade.addColorStop(1, 'rgba(7, 8, 12, 0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  ctx.font = '700 148px "Space Grotesk"';
  ctx.letterSpacing = '-5px';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(first, 72, 342);
  ctx.fillStyle = '#c4a5ff';
  ctx.fillText(last, 72, 482);
  ctx.font = '500 26px "JetBrains Mono"';
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#ece8f6';
  ctx.fillText(line, 78, 553);
}

(async () => {
  try {
    await Promise.all(['700 148px "Space Grotesk"', '500 26px "JetBrains Mono"'].map((font) => document.fonts.load(font, 'Arsen Đurđev')));
    for (const p of PICTURES) await picture(p);
    await fetch('/done', { method: 'POST' });
  } catch (err) {
    await fetch('/done', { method: 'POST', body: String(err?.stack ?? err) });
  }
})();
`;

/** The colour tokens of both themes, so the scene finds the same ones as on the site. */
function tokens() {
  const scss = readFileSync(join(ROOT, 'src', 'styles.scss'), 'utf8');
  return [/^:root\s*\{/m, /^:root\[data-theme='dark'\]\s*\{/m].map((selector) => {
    const m = selector.exec(scss);
    if (!m) throw new Error(`${selector} is not in src/styles.scss`);
    const block = scss.slice(m.index + m[0].length, scss.indexOf('\n}', m.index)).replace(/^\s*\/\/.*$/gm, '');
    return `${m[0]}${block}\n}`;
  }).join('\n');
}

const chrome = findChrome();
if (!chrome.path) fail(chrome.reason);

const bundle = await build({
  stdin: { contents: PAGE, resolveDir: ROOT, loader: 'js' },
  define: { PICTURES: JSON.stringify(PICTURES) },
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2022',
});
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: 'Space Grotesk'; font-weight: 500 700; src: url('/fonts/space-grotesk.woff2'); }
@font-face { font-family: 'JetBrains Mono'; font-weight: 400 600; src: url('/fonts/jetbrains-mono.woff2'); }
${tokens()}
</style><body><script src="/page.js"></script>`;

let finish;
const finished = new Promise((done) => (finish = done));
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method === 'POST') {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    response.end();
    if (url.pathname === '/done') return finish(body.toString());
    const picture = PICTURES.find((p) => p.file === url.searchParams.get('file'));
    if (!picture) return;
    const file = join(out, picture.file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
    console.log(`  ✔ ${relative(process.cwd(), file).replace(/\\/g, '/')}  ${picture.width}×${picture.height}, ${Math.round(body.length / 1024)} kB  (${url.searchParams.get('gpu')})`);
    return;
  }
  if (url.pathname === '/') return response.setHeader('content-type', 'text/html').end(html);
  if (url.pathname === '/page.js') return response.setHeader('content-type', 'text/javascript').end(bundle.outputFiles[0].text);
  const file = join(PUBLIC, url.pathname);
  if (!file.startsWith(PUBLIC) || !existsSync(file)) return response.writeHead(404).end();
  createReadStream(file).pipe(response);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));

const profile = mkdtempSync(join(tmpdir(), 'render-stage-'));
const backend = { win32: ['--use-angle=d3d11'], darwin: ['--use-angle=metal'] }[process.platform] ?? [];
const child = spawn(chrome.path, [
  '--headless=new', '--enable-gpu', '--ignore-gpu-blocklist', ...backend,
  `--user-data-dir=${profile}`, '--remote-debugging-port=0',
  ...QUIET_FLAGS, ...(options['chrome-flag'] ?? []),
  `http://127.0.0.1:${server.address().port}/`,
], { stdio: 'ignore', windowsHide: true });
child.on('error', (err) => finish(`could not start ${chrome.path}: ${err.message}`));
child.on('exit', () => finish('Chrome closed before the pictures were done'));
const timer = setTimeout(() => finish(`not done within ${TIMEOUT_S} s`), TIMEOUT_S * 1000);

const problem = await finished;
clearTimeout(timer);
child.removeAllListeners('exit');
if (child.exitCode === null) {
  const closed = new Promise((done) => child.once('exit', done));
  child.kill();
  await closed;
}
server.close();
server.closeAllConnections();
try {
  rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
} catch {
  // Chrome's helpers can hold the profile for a moment (Windows); the system clears its temp folder.
}
if (problem) fail(problem);

function fail(message) {
  console.error(`✖ render-stage: ${message}`);
  process.exit(1);
}
