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
//   APP_URL          where this copy of the app lives, like https://reader.example/ (more than one:
//                    separate them; the first is the main one). Writes app/openserial-client.json, so
//                    readers can buy, restore and sign in on authors' sites and come straight back.
//                    Vercel and Netlify give it themselves; on other hosts set it.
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
import { clientInfoFor, appBase, CLIENT_FILE } from '../app/js/connect.js';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const OUT = path.join(APP, 'config.json');
const CLIENT_OUT = path.join(APP, CLIENT_FILE);

// [config key, environment variable, one address or a list]
export const SETTINGS = [
  ['featured', 'FEATURED_LIST', 'one'],
  ['catalogs', 'CATALOGS', 'list'],
  ['clubs', 'CLUBS_URL', 'one'],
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

// Where this copy of the app lives: APP_URL, else what the host tells the build. Returns a list of
// addresses ending in "/" (the first is the main one), or [] when nobody said.
export function appAddresses(env = {}) {
  const raw = String(env.APP_URL ?? '').trim();
  let list = raw ? raw.split(/[\s,]+/).filter(Boolean) : [];
  if (!list.length) {
    // Vercel: the production address for production builds, else this deployment's own address.
    const vercel = env.VERCEL_ENV === 'production' ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_URL;
    // Netlify: the main address for production, else this deploy's own address.
    const netlify = env.NETLIFY ? (env.CONTEXT === 'production' ? env.URL : env.DEPLOY_PRIME_URL || env.URL) : null;
    const found = vercel || netlify || env.CF_PAGES_URL;
    if (found) list = [/^https?:\/\//.test(found) ? found : `https://${found}`];
  }
  return [...new Set(list.map(folderOf))];
}

// https://x.example/reader and https://x.example/reader/index.html both mean https://x.example/reader/
function folderOf(value) {
  const u = new URL(address(value, 'APP_URL'));
  if (!u.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(u.pathname)) u.pathname += '/';
  return appBase(u.href);
}

// The client info file (schema client) for these addresses, or null.
export function clientFromEnv(env = {}) {
  const homes = appAddresses(env);
  if (!homes.length) return null;
  return { ...clientInfoFor(homes[0]), return_to: homes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const text = JSON.stringify(configFromEnv(process.env), null, 2) + '\n';
    const client = clientFromEnv(process.env);
    const clientText = client ? JSON.stringify(client, null, 2) + '\n' : null;
    if (process.argv.includes('--print')) process.stdout.write(text + (clientText ? `\n${CLIENT_FILE}:\n${clientText}` : ''));
    else {
      fs.writeFileSync(OUT, text);
      console.log(`Wrote ${path.relative(process.cwd(), OUT) || OUT}:\n${text}`);
      if (clientText) {
        fs.writeFileSync(CLIENT_OUT, clientText);
        console.log(`Wrote ${path.relative(process.cwd(), CLIENT_OUT) || CLIENT_OUT}:\n${clientText}`);
      } else {
        fs.rmSync(CLIENT_OUT, { force: true });
        console.log(`No APP_URL: readers buy on authors' sites and paste their unlock link (set APP_URL to bring them straight back).`);
      }
    }
  } catch (e) {
    console.error(`Settings problem: ${e.message}`);
    process.exit(1);
  }
}
