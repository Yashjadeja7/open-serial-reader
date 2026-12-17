// Writes each host's own header file from the one policy, hosting/headers.json:
//   vercel.json     Vercel (also its build step and output folder)
//   app/_headers    Netlify and Cloudflare Pages
// server/static-server.js (Docker, any computer with Node) reads hosting/headers.json itself.
// Run it after changing hosting/headers.json (a test checks the files match):
//
//   node tools/hosting-files.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const readPolicy = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'hosting', 'headers.json'), 'utf8'));

export function vercelConfig(policy) {
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    framework: null,
    buildCommand: 'node tools/write-config.mjs',
    outputDirectory: 'app',
    headers: [
      { source: '/(.*)', headers: Object.entries(policy.headers).map(([key, value]) => ({ key, value })) },
      ...policy.noCache.map((source) => ({ source, headers: [{ key: 'Cache-Control', value: 'no-cache' }] })),
    ],
  };
}

export function headersFile(policy) {
  return [
    '# Made from hosting/headers.json by node tools/hosting-files.mjs. Read by Netlify and Cloudflare Pages.',
    '/*',
    ...Object.entries(policy.headers).map(([k, v]) => `  ${k}: ${v}`),
    ...policy.noCache.flatMap((p) => [p, '  Cache-Control: no-cache']),
    '',
  ].join('\n');
}

export const FILES = {
  'vercel.json': (policy) => JSON.stringify(vercelConfig(policy), null, 2) + '\n',
  'app/_headers': headersFile,
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const policy = readPolicy();
  for (const [file, make] of Object.entries(FILES)) {
    fs.writeFileSync(path.join(ROOT, file), make(policy));
    console.log(`Wrote ${file}`);
  }
}
