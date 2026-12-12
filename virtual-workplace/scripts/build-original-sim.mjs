#!/usr/bin/env node
/**
 * Builds the Simulation Lab page from the ORIGINAL JOVLIS workspace (repo root index.html, the version served at
 * obuoma.github.io/jovlis-workspace). The original code runs unchanged; this script only:
 *   1. drops the Google Fonts links (the Lab ships its own fonts),
 *   2. adds the JOVLIS Lab theme (sim-bridge/theme.css) after the original styles,
 *   3. adds sim-bridge/head.js before the original code (bridge, per-learner storage prefix, early theme),
 *   4. keys the original shift and history storage by learner,
 *   5. runs sim-bridge/bridge.js just before JW.boot(), and boots only when the Lab bridge is present.
 * Every replacement must match exactly once, or the build fails (so an upstream change cannot silently break it).
 *
 * Usage: node scripts/build-original-sim.mjs [outDir=dist/sim] [source=../index.html]
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const out = resolve(root, process.argv[2] ?? 'dist/sim');
const src = resolve(root, process.argv[3] ?? '../index.html');

export function transform(html, parts) {
  const once = (s, find, repl, what) => {
    const n = s.split(find).length - 1;
    if (n !== 1) throw new Error(`build-original-sim: expected exactly one ${what}, found ${n}`);
    return s.replace(find, () => repl);
  };
  let s = html;
  s = once(s, '<link rel="preconnect" href="https://fonts.googleapis.com">\n', '', 'Google Fonts preconnect');
  s = s.replace(/<link href="https:\/\/fonts\.googleapis\.com\/css2[^"]*" rel="stylesheet">\n?/g, (m) => { if (!m) throw new Error('fonts'); return ''; });
  if (s.includes('fonts.googleapis.com')) throw new Error('build-original-sim: Google Fonts link still present');
  s = once(s, '<title>JOVLIS Workspace</title>', '<title>JOVLIS Simulation Lab</title>', 'title');
  s = once(s, '<div id="jw-app" class="jw-app" data-screen="boot"></div>',
    `<style id="jovlis-lab-theme">\n${parts.css}\n</style>\n<script id="jovlis-lab-head">\n${parts.head}\n</script>\n<div id="jw-app" class="jw-app" data-screen="boot"></div>`, 'app root');
  s = once(s, "const PK='jw-prefs-v1',SK='jw-session-v1',HK='jw-history-v1';",
    "const PK='jw-prefs-v1',SK=(window.JW_KEY_PREFIX||'')+'jw-session-v1',HK=(window.JW_KEY_PREFIX||'')+'jw-history-v1';", 'storage keys');
  s = once(s, '\n;\nJW.boot&&JW.boot();\n</script>',
    `\n;\n/* ---- JOVLIS Lab bridge ---- */\n${parts.bridge}\n;\nif(JW.lab&&JW.lab.ok)JW.boot&&JW.boot();\n</script>`, 'boot call');
  return s;
}

function main() {
  if (!existsSync(src)) throw new Error(`build-original-sim: source not found: ${src}`);
  const html = readFileSync(src, 'utf8');
  const parts = {
    css: readFileSync(resolve(root, 'sim-bridge/theme.css'), 'utf8'),
    head: readFileSync(resolve(root, 'sim-bridge/head.js'), 'utf8'),
    bridge: readFileSync(resolve(root, 'sim-bridge/bridge.js'), 'utf8'),
  };
  const page = transform(html, parts);
  mkdirSync(resolve(out, 'fonts'), { recursive: true });
  writeFileSync(resolve(out, 'index.html'), page);
  const fonts = [
    ['@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter-latin-wght-normal.woff2'],
    ['@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2', 'plus-jakarta-sans-latin-wght-normal.woff2'],
    ['@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2', 'jetbrains-mono-latin-wght-normal.woff2'],
  ];
  for (const [from, to] of fonts) copyFileSync(resolve(root, 'node_modules', from), resolve(out, 'fonts', to));
  const srcHash = createHash('sha256').update(html).digest('hex').slice(0, 12);
  console.log(`build-original-sim: ${out}/index.html (${(page.length / 1024 / 1024).toFixed(2)} MB) from original ${srcHash}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
