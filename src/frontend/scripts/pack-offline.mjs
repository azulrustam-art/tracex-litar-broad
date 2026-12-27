#!/usr/bin/env node
// Post-process the `--mode offline` build into ONE self-contained file:
//   dist-offline/boardripper-lite.html
// vite-plugin-singlefile already inlines JS + CSS into index.html; this step
// inlines the favicon and drops the leftover files (the stray parse-worker
// chunk + public assets), which the offline build parses on the main thread and
// never references. Result: a single HTML you can open straight from file://.
import { readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../dist-offline', import.meta.url));
const OUT_FILE = 'tracex-litar-broad-offline.html';
let html = await readFile(join(OUT, 'index.html'), 'utf8');

// Inline the logo/favicon (logo.png) as a data URI so no external file is needed.
try {
  const logoPng = await readFile(join(OUT, 'logo.png'));
  const dataUri = 'data:image/png;base64,' + logoPng.toString('base64');
  html = html.replace(/href="\.\/logo\.png"/g, `href="${dataUri}"`);
  html = html.replace(/"\.\/logo\.png"/g, `"${dataUri}"`);
} catch { /* no favicon shipped — fine */ }

// Inline the local A.S.E collaboration banner so the single offline HTML opens
// straight from file:// with zero external asset failures (source stays clean).
try {
  const banner = await readFile(join(OUT, 'ase-collab-banner.webp'));
  const bannerUri = 'data:image/webp;base64,' + banner.toString('base64');
  html = html.replace(/"\.\/ase-collab-banner\.webp"/g, `"${bannerUri}"`);
} catch { /* banner optional if absent */ }

// The single file is a download, not an installable site: an external
// apple-touch-icon would be the one reference that fails under file://
// (tests/offline-file.spec.ts asserts zero failed loads).
html = html.replace(/\s*<link rel="apple-touch-icon"[^>]*>/g, '');
html = html.replace(/\s*<link[^>]*href="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"]*"[^>]*>/g, '');

await writeFile(join(OUT, OUT_FILE), html);

// Keep ONLY the single file.
for (const entry of await readdir(OUT)) {
  if (entry !== OUT_FILE) await rm(join(OUT, entry), { recursive: true, force: true });
}

// The authoritative "no external refs" check is the file:// E2E
// (tests/offline-file.spec.ts): any real external reference would fail to load
// under file:// and surface as a failed request. A regex scan here can't tell a
// real tag from the src=/href= string literals inside 7 MB of inlined app JS.
console.log(`packed dist-offline/${OUT_FILE} (${(html.length / 1024 / 1024).toFixed(1)} MB)`);
