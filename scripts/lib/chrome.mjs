import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

/** Path of a Chrome/Chromium binary, or throws. Order: CHROME_PATH, PI_DURABLE_CHROME, well-known locations, PATH. */
export function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PI_DURABLE_CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) if (existsSync(p)) return p;
  for (const name of ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser']) {
    try {
      const p = execFileSync('which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (p) return p;
    } catch { /* not on PATH */ }
  }
  throw new Error('No Chrome found; set CHROME_PATH (or PI_DURABLE_CHROME) to a Chrome/Chromium binary');
}
