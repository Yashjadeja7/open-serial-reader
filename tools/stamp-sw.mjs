// Writes the list of the app's own files and a version into app/sw.js, so that installed copies of the
// app notice an update the next time they're opened. Run it after changing anything in app/:
//
//   node tools/stamp-sw.mjs
//
// (The test suite checks that app/sw.js is up to date and says so if it isn't.)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const SW = path.join(APP, 'sw.js');
// Not part of the shell: the service worker itself, the host's own settings (fetched fresh each time,
// and different on every host), the front page's pictures (welcome/), and the header rules Netlify and Cloudflare Pages read (never served).
const SKIP = new Set(['sw.js', 'config.json', 'openserial-client.json', '_headers']);

export function shellFiles(dir = APP) {
  const out = [];
  const walk = (d) => {
    for (const name of fs.readdirSync(d).sort()) {
      const full = path.join(d, name);
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (name.startsWith('.') || rel === 'welcome') continue;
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = shellFiles();
  const version = shellVersion(files);
  const before = fs.readFileSync(SW, 'utf8');
  const after = stamped(before, files, version);
  if (after !== before) fs.writeFileSync(SW, after);
  console.log(`app/sw.js: version ${version}, ${files.length} files${after === before ? ' (already up to date)' : ''}`);
}
