// Run this after changing anything in app/:
//
//   node tools/stamp-sw.mjs
//
// It writes two things. (The test suite checks that they are up to date and says so if they aren't.)
//   1. Into app/sw.js: the list of the app's own files and a version, so that installed copies of the app
//      notice an update the next time they're opened.
//   2. Into app/js/boot.js: which code files each screen needs, so that a browser on its
//      first visit loads them side by side instead of finding out about them one after the other.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const SW = path.join(APP, 'sw.js');
// Not part of the shell: the service worker itself, the host's own settings (fetched fresh each time,
// and different on every host), and the header rules Netlify and Cloudflare Pages read (never served).
const SKIP = new Set(['sw.js', 'config.json', 'openserial-client.json', '_headers']);

export function shellFiles(dir = APP) {
  const out = [];
  const walk = (d) => {
    for (const name of fs.readdirSync(d).sort()) {
      const full = path.join(d, name);
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (name.startsWith('.')) continue;
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (!SKIP.has(rel)) out.push(rel);
    }
  };
  walk(dir);
  return out;
}

export function shellVersion(files, dir = APP) {
  const hash = crypto.createHash('sha256');
  for (const f of files) hash.update(f + '\0').update(fs.readFileSync(path.join(dir, f))).update('\0');
  return hash.digest('hex').slice(0, 12);
}

export function stamped(source, files, version) {
  return source
    .replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`)
    .replace(/const FILES = \[[\s\S]*?\];/, `const FILES = [\n${files.map((f) => `  '${f}',`).join('\n')}\n];`);
}

// ---------- 2. what to load at the same time ----------

const importsOf = (file, dir) => [...fs.readFileSync(path.join(dir, 'js', file), 'utf8').matchAll(/^(?:import|export)\b[^'"]*?from\s*'(\.[^']+)'|^import\s*'(\.[^']+)'/gm)].map((m) => path.posix.join(path.posix.dirname(file), m[1] || m[2]));
export function codeFor(file, dir = APP, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const f of importsOf(file, dir)) codeFor(f, dir, seen);
  return seen;
}
// The screens somebody can land on first, and the file each one is in.
const FIRST_SCREENS = { welcome: 'views-welcome.js', home: 'views-home.js', library: 'views-library.js', novel: 'views-novel.js', open: 'views-library.js', read: 'views-reader.js' };
const names = (files) => files.map((f) => f.replace(/\.js$/, '')).join(' ');
export function withCodeLists(boot, dir = APP) {
  const app = codeFor('main.js', dir);
  const lists = [['app', [...app].slice(1)], ...Object.entries(FIRST_SCREENS).map(([route, file]) => [route, [...codeFor(file, dir)].filter((f) => !app.has(f))])];
  return boot.replace(/(var CODE = \{\n)[\s\S]*?( {2}\};)/, `$1${lists.map(([name, files]) => `    ${name}: '${names(files)}',`).join('\n')}\n$2`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const BOOT = path.join(APP, 'js/boot.js');
  const boot = fs.readFileSync(BOOT, 'utf8');
  if (withCodeLists(boot) !== boot) fs.writeFileSync(BOOT, withCodeLists(boot));
  const files = shellFiles();
  const version = shellVersion(files);
  const before = fs.readFileSync(SW, 'utf8');
  const after = stamped(before, files, version);
  if (after !== before) fs.writeFileSync(SW, after);
  console.log(`app/sw.js: version ${version}, ${files.length} files${after === before ? ' (already up to date)' : ''}`);
}
