// scripts/chrome.mjs
// Finding Chrome, and the flags that keep a headless one to itself. Used by check-shaders.mjs and
// render-stage.mjs.

import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

/** CHROME_BIN, else the first Chrome, Chromium or Edge in the usual places: { path } or { reason }. */
export function findChrome() {
  const fromEnv = process.env.CHROME_BIN;
  if (fromEnv) {
    const path = existsSync(fromEnv) ? fromEnv : which(fromEnv);
    return path ? { path } : { reason: `CHROME_BIN is set to ${fromEnv}, which does not exist` };
  }
  const env = (name) => process.env[name] ?? '';
  const candidates = {
    win32: [
      ...['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].map((v) => env(v) && join(env(v), 'Google', 'Chrome', 'Application', 'chrome.exe')),
      env('LOCALAPPDATA') && join(env('LOCALAPPDATA'), 'Chromium', 'Application', 'chrome.exe'),
      ...['PROGRAMFILES(X86)', 'PROGRAMFILES'].map((v) => env(v) && join(env(v), 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    ],
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ],
  }[process.platform] ?? [];
  const onPath = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  const path =
    candidates.find((p) => p && existsSync(p)) ??
    onPath.map(which).find(Boolean) ??
    ['/opt/google/chrome/chrome', '/snap/bin/chromium'].find((p) => process.platform === 'linux' && existsSync(p));
  return path ? { path } : { reason: 'Chrome not found; set CHROME_BIN to a Chrome or Chromium binary' };
}

function which(name) {
  const exts = process.platform === 'win32' ? ['', '.exe'] : [''];
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const p = join(dir, name + ext);
      try {
        if (statSync(p).isFile()) return p;
      } catch {
        // not here
      }
    }
  }
  return null;
}

export const QUIET_FLAGS = [
  // Keep Chrome's own background services quiet; on a long --bench they'd share the CPU.
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-default-apps',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--disable-breakpad',
  '--metrics-recording-only',
  '--mute-audio',
  '--disable-features=Translate,OptimizationHints,MediaRouter',
  // Unprivileged Linux runners (GitHub's ubuntu-24.04) can't use the sandbox; see karma.conf.js.
  ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
];
