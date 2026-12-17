// The web server for the Docker image, or any computer with Node: serves the app/ folder with the
// headers in hosting/headers.json, like every other host. No packages. Unlike the dev server it has no
// pretend hosts and no testing switches: only the app's own files.
//
//   node server/static-server.js       PORT (default 8080), HOST (default 0.0.0.0), APP_DIR (default app/)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const readPolicy = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'hosting', 'headers.json'), 'utf8'));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// The headers for the app's files: the security headers, and "check for a newer copy every time" on
// every file (more than the policy's noCache list asks; cheap, because unchanged files answer
// "not modified", and the installed app keeps its own copies anyway).
export const fileHeaders = (policy) => ({ ...policy.headers, 'Cache-Control': 'no-cache' });

// The file for an address, or null. Never leaves the folder; hidden files and _headers aren't served.
function fileFor(root, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.some((p) => p.startsWith('.') || p === '_headers')) return null;
  let file = path.resolve(root, ...parts);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

export function createStaticServer({ root = path.join(ROOT, 'app'), policy = readPolicy() } = {}) {
  const dir = path.resolve(root);
  return http.createServer((req, res) => {
    const plain = (status, text, extra = {}) => {
      res.writeHead(status, { ...policy.headers, 'Content-Type': 'text/plain; charset=utf-8', ...extra });
      res.end(req.method === 'HEAD' ? undefined : text);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'Method not allowed', { Allow: 'GET, HEAD' });
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return plain(400, 'Bad address');
    }
    if (pathname.includes('\0') || pathname.includes('\\')) return plain(400, 'Bad address');
    const file = fileFor(dir, pathname);
    if (!file) return plain(404, 'Not found');
    const stat = fs.statSync(file);
    const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const headers = {
      ...fileHeaders(policy),
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      ETag: etag,
      'Last-Modified': stat.mtime.toUTCString(),
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '0.0.0.0';
  createStaticServer({ root: process.env.APP_DIR ? path.resolve(process.env.APP_DIR) : undefined }).listen(port, host, () => {
    console.log(`Serial Reader: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}/`);
  });
}
