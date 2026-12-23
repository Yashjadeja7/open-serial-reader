// A tiny local web server for development. No packages needed.
//
//   /                      the reader app (the app/ folder)
//   /dev-sites             which pretend hosts exist (the app reads this at start)
//   /sites/<host>/<path>   files for a pretend host, e.g. /sites/saltlantern.example/novel.json
//   /openserial-client.json this copy's client info (for buying and signing in on authors' sites),
//                          made from the address the browser used, unless app/ has its own
//
// DEV_HOSTS="vell.example=http://127.0.0.1:7310" passes /sites/vell.example/… (every method) on to a
// running Open Serial host in test mode (the spec repo's host/, with "dev": {}), so buying, gifts,
// comments and sign-in can be tried end to end. Give that host "outbound": { "localhost:8080":
// "http://localhost:8080" } so it can read this app's client info (the address must match exactly).
//
// DEV_PROVIDERS="http://localhost:7320" names reader-account services running on this computer (the spec
// repo's provider/, started with OPENSERIAL_DEV_LOCALHOST=1). The first is the one "Make a free account"
// uses (ACCOUNTS_URL does the same), and this copy's security rules let the app reach them (a real copy
// only reaches https addresses). CLUBS_URL="http://localhost:7300" does the same for a club service.
//
// Real author hosts are just static file servers too; this one adds the headers the spec asks for
// (core 13.1: CORS on every file, the right content types) and answers "not changed" (304) when the
// app sends If-None-Match, like a polite real host would.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientInfoFor } from '../app/js/connect.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_REPO = path.resolve(ROOT, process.env.SPEC_REPO || '../Web novel');
const PORT = Number(process.env.PORT || 8080);
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'dev-sites.json'), 'utf8'));
const PROXIES = new Map(
  String(process.env.DEV_HOSTS || '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((pair) => pair.split('='))
    .filter(([host, target]) => /^[a-z0-9.-]+$/.test(host || '') && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(target || ''))
    .map(([host, target]) => [host, target.replace(/\/$/, '')]),
);
const localOnes = (text) =>
  String(text || '')
    .split(/[\s,]+/)
    .filter((a) => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(a))
    .map((a) => a.replace(/\/$/, ''));
const DEV_PROVIDERS = localOnes(`${process.env.ACCOUNTS_URL || ''} ${process.env.DEV_PROVIDERS || ''}`);
const DEV_CLUBS = localOnes(process.env.CLUBS_URL)[0] || null;
const LOCAL_SERVICES = [...DEV_PROVIDERS, ...(DEV_CLUBS ? [DEV_CLUBS] : [])];
const allowLocal = (csp) => (LOCAL_SERVICES.length ? csp.replace("connect-src 'self' https:", `connect-src 'self' https: ${LOCAL_SERVICES.join(' ')}`).replace("img-src 'self' https:", `img-src 'self' https: ${LOCAL_SERVICES.join(' ')}`) : csp);
// The app's own files get the same security headers as on a real host (hosting/headers.json).
const APP_HEADERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'hosting', 'headers.json'), 'utf8')).headers;
APP_HEADERS['Content-Security-Policy'] = allowLocal(APP_HEADERS['Content-Security-Policy']);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.sig': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
};

const folderPath = (f) => (f.startsWith('spec:') ? path.join(SPEC_REPO, f.slice(5)) : path.join(ROOT, f));

// Find a file inside a folder without ever leaving it (no "../" tricks).
function findIn(folder, rel) {
  const base = path.resolve(folder);
  let file = path.resolve(base, '.' + path.sep + rel);
  if (file !== base && !file.startsWith(base + path.sep)) return null;
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

function siteFile(host, rel) {
  const site = CONFIG.sites[host];
  if (!site) return null;
  rel = rel.replace(/^\/+/, '');
  if (site.aliases && site.aliases[rel]) rel = site.aliases[rel];
  else if ((site.hidden || []).some((h) => rel.startsWith(h))) return null;
  for (const [prefix, f] of Object.entries(site.mounts || {})) {
    if (rel.startsWith(prefix)) return findIn(folderPath(f), rel.slice(prefix.length));
  }
  for (const f of site.folders || []) {
    const file = findIn(folderPath(f), rel);
    if (file) return file;
  }
  return null;
}

function send(req, res, file, extra = {}) {
  const stat = fs.statSync(file);
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const headers = {
    ...extra,
    'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'ETag, Last-Modified, Retry-After',
    'Cache-Control': 'no-cache',
    ETag: etag,
    'Last-Modified': stat.mtime.toUTCString(),
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end('Not found');
}

const down = new Set(); // hosts pretending to be offline

// Hand a request for a pretend host to the real test host running it (DEV_HOSTS).
function passOn(req, res, target) {
  const out = http.request(target + req.url, { method: req.method, headers: { ...req.headers } }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  out.on('error', () => {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end('The test host is not running');
  });
  req.pipe(out);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  const proxied = /^\/sites\/([a-z0-9.-]+)(\/|$)/.exec(url.pathname);
  if (proxied && PROXIES.has(proxied[1])) return passOn(req, res, PROXIES.get(proxied[1]));
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }
  // The app's settings file. The live site writes its own; locally, dev-sites.json supplies one.
  if (pathname === '/config.json' && !fs.existsSync(path.join(ROOT, 'app', 'config.json'))) {
    const { about, ...config } = CONFIG.appConfig || {};
    if (DEV_PROVIDERS.length) Object.assign(config, { accounts: DEV_PROVIDERS[0], providers: [...(config.providers || []), ...DEV_PROVIDERS] });
    // Never the live club service from a test copy: a local one, or none.
    config.clubs = DEV_CLUBS ? `${DEV_CLUBS}/` : null;
    if (DEV_CLUBS && process.env.CLUBS_MAIN_CODE) config.catalogs = [...(config.catalogs || []), `${DEV_CLUBS}/c/${process.env.CLUBS_MAIN_CODE}/catalog.json`];
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify(config));
  }
  // Client info for this copy, at the address the browser used (http://localhost:8080/).
  if (pathname === '/openserial-client.json' && !fs.existsSync(path.join(ROOT, 'app', 'openserial-client.json'))) {
    const base = `http://${/^[a-z0-9.[\]:-]+$/i.test(req.headers.host || '') ? req.headers.host : `localhost:${PORT}`}/`;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify(clientInfoFor(base), null, 2));
  }
  if (pathname === '/dev-sites') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify({ hosts: [...new Set([...Object.keys(CONFIG.sites), ...PROXIES.keys()])], down: [...down] }));
  }
  // Testing helper: make a pretend host act as if it's offline (503), or bring it back.
  const toggle = /^\/dev-sites\/(down|up)\/([a-z0-9.-]+)$/.exec(pathname);
  if (toggle && CONFIG.sites[toggle[2]]) {
    if (toggle[1] === 'down') down.add(toggle[2]);
    else down.delete(toggle[2]);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end(`${toggle[2]} is now ${toggle[1]}\n`);
  }
  const m = /^\/sites\/([a-z0-9.-]+)(\/.*)?$/.exec(pathname);
  if (m && down.has(m[1])) {
    res.writeHead(503, { 'Retry-After': '120', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Retry-After' });
    return res.end('Pretending to be down');
  }
  if (m) {
    const file = siteFile(m[1], m[2] || '/');
    return file ? send(req, res, file) : notFound(res);
  }
  const file = findIn(path.join(ROOT, 'app'), pathname.replace(/^\/+/, ''));
  if (file && LOCAL_SERVICES.length && path.basename(file) === 'index.html') {
    // The page's own copy of the security rules, with the local account services added.
    res.writeHead(200, { ...APP_HEADERS, 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
    return res.end(allowLocal(fs.readFileSync(file, 'utf8')));
  }
  return file ? send(req, res, file, APP_HEADERS) : notFound(res);
});

if (!fs.existsSync(SPEC_REPO)) console.warn(`Warning: spec repo not found at ${SPEC_REPO}. Set SPEC_REPO to its folder.`);
server.listen(PORT, () => {
  console.log(`Reader app:  http://localhost:${PORT}/`);
  console.log(`Test hosts:  ${Object.keys(CONFIG.sites).join(', ')} (served from /sites/<host>/)`);
  for (const [host, target] of PROXIES) console.log(`Passed on:   ${host} -> ${target}/sites/${host}/`);
  for (const p of DEV_PROVIDERS) console.log(`Account service: ${p}`);
  if (DEV_CLUBS) console.log(`Club service: ${DEV_CLUBS}`);
});
