#!/usr/bin/env node
/**
 * TraceX Litar Broad — Desktop Installer Builder (Electron).
 *
 * Builds the frontend in `--mode installer` (`dist-installer/`), stages it into
 * `desktop/webapp/`, and optionally packages desktop binaries via `@electron/packager`
 * under `desktop/out-installer/`. Never embeds secrets.
 *
 * Usage:
 *   node build-installer.mjs --prepare-only   # build & stage desktop/webapp only
 *   node build-installer.mjs --win            # package Windows x64 installer dir
 *   node build-installer.mjs --mac            # package macOS bundle
 *   node build-installer.mjs --linux          # package Linux bundle
 *   node build-installer.mjs --all            # package win32 + darwin + linux
 */
import { execSync } from 'child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'src', 'frontend');
const DESKTOP = __dirname;
const DIST_INSTALLER = path.join(FRONTEND, 'dist-installer');
const WEBAPP_DIR = path.join(DESKTOP, 'webapp');
const OUT_DIR = path.join(DESKTOP, 'out-installer');

const pkg = JSON.parse(readFileSync(path.join(FRONTEND, 'package.json'), 'utf8'));
const APP_VERSION = pkg.version;

const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
const prepareOnly = hasFlag('--prepare-only');
const buildAll = hasFlag('--all');
const buildWin = buildAll || hasFlag('--win');
const buildMac = buildAll || hasFlag('--mac');
const buildLinux = buildAll || hasFlag('--linux');

function run(cmd, cwd = ROOT) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

console.log(`\n=== Building TraceX Litar Broad Installer Frontend v${APP_VERSION} ===`);
run('npm run build:installer', FRONTEND);

const indexHtml = path.join(DIST_INSTALLER, 'index.html');
if (!existsSync(indexHtml)) {
  throw new Error(`Expected ${indexHtml} to exist after build:installer`);
}

console.log('\n=== Staging dist-installer/ -> desktop/webapp/ ===');
if (existsSync(WEBAPP_DIR)) rmSync(WEBAPP_DIR, { recursive: true, force: true });
mkdirSync(WEBAPP_DIR, { recursive: true });
cpSync(DIST_INSTALLER, WEBAPP_DIR, { recursive: true });

if (!existsSync(path.join(WEBAPP_DIR, 'index.html'))) {
  throw new Error('Failed to stage desktop/webapp/index.html');
}

if (prepareOnly || (!buildWin && !buildMac && !buildLinux)) {
  console.log(`\nPrepared desktop installer webapp successfully at: ${WEBAPP_DIR}`);
  process.exit(0);
}

const packager = (await import('@electron/packager')).default;
if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true, force: true });

const ignore = [
  /^\/out($|\/)/,
  /^\/out-legacy($|\/)/,
  /^\/out-win($|\/)/,
  /^\/out-installer($|\/)/,
  /^\/build-.*\.mjs$/,
  /^\/.*\.test\.js$/,
  /^\/node_modules\/@electron\/packager/,
  /^\/node_modules\/@electron\/universal/,
  /^\/node_modules\/electron($|\/)/,
];

const targets = [];
if (buildWin) targets.push({ platform: 'win32', arch: 'x64' });
if (buildMac) targets.push({ platform: 'darwin', arch: process.arch === 'arm64' ? 'arm64' : 'x64' });
if (buildLinux) targets.push({ platform: 'linux', arch: process.arch === 'arm64' ? 'arm64' : 'x64' });

for (const target of targets) {
  console.log(`\n=== Packaging TraceX Litar Broad (${target.platform}/${target.arch}) ===`);
  const winIcon = path.join(DESKTOP, 'icon.ico');
  const paths = await packager({
    dir: DESKTOP,
    name: 'TraceX Litar Broad',
    platform: target.platform,
    arch: target.arch,
    out: OUT_DIR,
    overwrite: true,
    appVersion: APP_VERSION,
    icon: target.platform === 'win32' && existsSync(winIcon) ? winIcon : undefined,
    ignore,
  });
  console.log(`Packaged: ${paths.join(', ')}`);
}
