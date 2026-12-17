// Writes app/config.json from environment variables, for hosts with a build step (Vercel, Netlify,
// Cloudflare Pages, GitHub Pages) and for the Docker image, which runs it at start. Without it, the app
// uses the defaults in app/js/config.js, so uploading the app/ folder as it is also works.
//
//   FEATURED_LIST    a reading list shown as "Stories to try"                    -> featured
//   CATALOGS         catalog links, separated by commas or spaces                -> catalogs
//   DIRECTORIES      directory addresses, separated by commas or spaces          -> directories
//   PROVIDERS        reader-account services whose reviews are shown             -> providers
//   AUTHOR_APP_URL   the writing desk ("Write your own story"; its previews open) -> authorApp
//   AUTHOR_APPS      other writing desks whose previews open without asking      -> authorApps
//
// Unset or empty: the default. "none": turned off. Addresses must start with https:// (http:// only on
// this computer); anything else stops the build with a message, so a typo can't go live.
//
//   node tools/write-config.mjs            writes app/config.json
//   node tools/write-config.mjs --print    prints it instead
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG } from '../app/js/config.js';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'config.json');

// [config key, environment variable, one address or a list]
export const SETTINGS = [
  ['featured', 'FEATURED_LIST', 'one'],
  ['catalogs', 'CATALOGS', 'list'],
  ['directories', 'DIRECTORIES', 'list'],
  ['providers', 'PROVIDERS', 'list'],
  ['authorApp', 'AUTHOR_APP_URL', 'one'],
  ['authorApps', 'AUTHOR_APPS', 'list'],
];

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

function address(value, name) {
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new Error(`${name}: "${value}" isn't a web address. Addresses start with https://`);
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL.test(u.hostname))) throw new Error(`${name}: "${value}" must start with https://`);
  return u.href;
}

// Environment variables -> the config.json object (every key present).
export function configFromEnv(env = {}) {
  const config = {};
  for (const [key, name, kind] of SETTINGS) {
    const raw = String(env[name] ?? '').trim();
    if (!raw) config[key] = DEFAULT_CONFIG[key];
    else if (raw.toLowerCase() === 'none') config[key] = kind === 'list' ? [] : null;
    else if (kind === 'one') config[key] = address(raw, name);
    else config[key] = raw.split(/[\s,]+/).filter(Boolean).map((v) => address(v, name));
  }
  return config;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const text = JSON.stringify(configFromEnv(process.env), null, 2) + '\n';
    if (process.argv.includes('--print')) process.stdout.write(text);
    else {
      fs.writeFileSync(OUT, text);
      console.log(`Wrote ${path.relative(process.cwd(), OUT) || OUT}:\n${text}`);
    }
  } catch (e) {
    console.error(`Settings problem: ${e.message}`);
    process.exit(1);
  }
}
