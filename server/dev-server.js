// A tiny local web server for development. No packages needed.
//
//   /                      the reader app (the app/ folder)
//   /dev-sites             which pretend hosts exist (the app reads this at start)
//   /sites/<host>/<path>   files for a pretend host, e.g. /sites/saltlantern.example/novel.json
//
// Real author hosts are just static file servers too; this one adds the headers the spec asks for
// (core 13.1: CORS on every file, the right content types) and answers "not changed" (304) when the
// app sends If-None-Match, like a polite real host would.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_REPO = path.resolve(ROOT, process.env.SPEC_REPO || '../Web novel');
const PORT = Number(process.env.PORT || 8080);
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'dev-sites.json'), 'utf8'));
// The app's own files get the same security headers as on a real host (hosting/headers.json).
const APP_HEADERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'hosting', 'headers.json'), 'utf8')).headers;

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

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }
  // The app's settings file. The live site writes its own; locally, dev-sites.json supplies one.
  if (pathname === '/config.json' && !fs.existsSync(path.join(ROOT, 'app', 'config.json'))) {
    const { about, ...config } = CONFIG.appConfig || {};
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify(config));
  }
  if (pathname === '/dev-sites') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify({ hosts: Object.keys(CONFIG.sites), down: [...down] }));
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
  return file ? send(req, res, file, APP_HEADERS) : notFound(res);
});

if (!fs.existsSync(SPEC_REPO)) console.warn(`Warning: spec repo not found at ${SPEC_REPO}. Set SPEC_REPO to its folder.`);
server.listen(PORT, () => {
  console.log(`Reader app:  http://localhost:${PORT}/`);
  console.log(`Test hosts:  ${Object.keys(CONFIG.sites).join(', ')} (served from /sites/<host>/)`);
});
