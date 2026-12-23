// Hosting anywhere: settings from environment variables (tools/write-config.mjs), one header policy
// (hosting/headers.json) carried by every host's own file, and the production server for Docker.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configFromEnv, clientFromEnv, SETTINGS } from '../tools/write-config.mjs';
import { vercelConfig, headersFile, readPolicy } from '../tools/hosting-files.mjs';
import { createStaticServer } from '../server/static-server.js';
import { shellFiles } from '../tools/stamp-sw.mjs';
import { DEFAULT_CONFIG, withDefaults } from '../app/js/config.js';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const policy = readPolicy();
const DEMO = {
  featured: 'https://yashjadeja7.github.io/open-serial/demo/featured.json',
  catalog: 'https://yashjadeja7.github.io/open-serial/demo/catalog.json#key=icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8',
  clubs: 'https://serialclubs.vercel.app/',
  mainClub: 'https://serialclubs.vercel.app/c/100000/catalog.json',
  desk: 'https://writing-desk-iota.vercel.app/',
};

test('with no settings at all, the app uses the live demo and the writing desk', () => {
  assert.deepEqual(configFromEnv({}), DEFAULT_CONFIG);
  assert.equal(DEFAULT_CONFIG.featured, DEMO.featured);
  assert.deepEqual(DEFAULT_CONFIG.catalogs, [DEMO.catalog, DEMO.mainClub]);
  assert.equal(DEFAULT_CONFIG.clubs, DEMO.clubs);
  assert.equal(DEFAULT_CONFIG.authorApp, DEMO.desk);
  // No config.json, or a broken one: the defaults. A key set in config.json wins, null turns it off.
  for (const fetched of [null, undefined, 'oops', [1, 2], 42]) assert.deepEqual(withDefaults(fetched), DEFAULT_CONFIG);
  assert.equal(withDefaults({ featured: null }).featured, null);
  assert.equal(withDefaults({ authorApp: 'https://desk.example.org/' }).authorApp, 'https://desk.example.org/');
  assert.deepEqual(withDefaults({ authorApp: 'https://desk.example.org/' }).catalogs, DEFAULT_CONFIG.catalogs);
});

test('environment variables become config.json settings', () => {
  const config = configFromEnv({
    FEATURED_LIST: ' https://lists.example/featured.json ',
    CATALOGS: 'https://a.example/catalog.json#key=abc, https://b.example/catalog.json\nhttps://c.example/catalog.json',
    CLUBS_URL: 'https://clubs.example/',
    DIRECTORIES: 'https://dir.example/info.json',
    PROVIDERS: 'none',
    ACCOUNTS_URL: 'https://accounts.example/',
    APP_CONTACT: 'help@reader.example',
    AUTHOR_APP_URL: 'https://desk.example.org',
    AUTHOR_APPS: 'http://localhost:5190/ https://second.example/',
  });
  assert.deepEqual(config, {
    featured: 'https://lists.example/featured.json',
    catalogs: ['https://a.example/catalog.json#key=abc', 'https://b.example/catalog.json', 'https://c.example/catalog.json'],
    clubs: 'https://clubs.example/',
    directories: ['https://dir.example/info.json'],
    accounts: 'https://accounts.example/',
    providers: [],
    authorApp: 'https://desk.example.org/',
    authorApps: ['http://localhost:5190/', 'https://second.example/'],
    contact: 'mailto:help@reader.example',
  });
  assert.deepEqual(Object.keys(config), SETTINGS.map(([key]) => key));
  assert.equal(configFromEnv({ FEATURED_LIST: 'NONE' }).featured, null, '"none" turns one off');
  assert.equal(configFromEnv({ AUTHOR_APP_URL: '' }).authorApp, DEMO.desk, 'empty means the default');
  assert.equal(configFromEnv({ PROVIDERS: 'https://one.example/, https://two.example/' }).accounts, 'https://one.example/', 'without ACCOUNTS_URL, the first provider is where readers sign in');
  // A typo stops the build with a message instead of going live.
  for (const [name, value] of [['AUTHOR_APP_URL', 'desk.example.org'], ['FEATURED_LIST', 'http://lists.example/featured.json'], ['CATALOGS', 'https://ok.example/c.json, ftp://bad.example/c.json'], ['AUTHOR_APPS', 'javascript:alert(1)']]) {
    assert.throws(() => configFromEnv({ [name]: value }), new RegExp(name));
  }
});

test('the GitHub Pages workflow writes exactly the live demo settings with the same script', () => {
  const yml = read('.github/workflows/pages.yml');
  assert.match(yml, /run: node tools\/write-config\.mjs/);
  assert.match(yml, /path: app\n/);
  const env = Object.fromEntries([...yml.matchAll(/^\s+([A-Z_]+): '([^']*)'$/gm)].map((m) => [m[1], m[2]]));
  assert.deepEqual(configFromEnv(env), { ...DEFAULT_CONFIG, featured: DEMO.featured, catalogs: [DEMO.catalog, DEMO.mainClub], authorApp: DEMO.desk });
  assert.deepEqual(Object.keys(env).sort(), ['APP_URL', 'AUTHOR_APPS', 'AUTHOR_APP_URL', 'CATALOGS', 'CLUBS_URL', 'FEATURED_LIST']);
  // The live demo publishes its client info, so readers come back to it after buying.
  assert.equal(clientFromEnv(env).client_id, 'https://yashjadeja7.github.io/open-serial-reader/openserial-client.json');
});

test('the header policy is the page policy, plus what only a header can say', () => {
  const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(read('app/index.html'))[1];
  assert.equal(policy.headers['Content-Security-Policy'], `${meta}; frame-ancestors 'none'`);
  assert.equal(policy.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(policy.headers['Referrer-Policy'], 'no-referrer');
  assert.match(policy.headers['Permissions-Policy'], /camera=\(\)/);
  assert.deepEqual(policy.noCache, ['/', '/index.html', '/sw.js', '/config.json', '/manifest.webmanifest', '/openserial-client.json']);
  // Cutting the opener would break "Preview in Serial Reader" from the writing desk.
  assert.ok(!Object.keys(policy.headers).some((k) => /cross-origin-opener/i.test(k)));
});

// What a host's file says, as { '<address pattern>': { header: value } }.
function vercelRules(file) {
  const json = JSON.parse(file);
  return Object.fromEntries(json.headers.map((r) => [r.source === '/(.*)' ? '/*' : r.source, Object.fromEntries(r.headers.map((x) => [x.key, x.value]))]));
}
function headersFileRules(file) {
  const rules = {};
  let at = null;
  for (const line of file.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) rules[(at = line.trim())] = {};
    else {
      const i = line.indexOf(':');
      rules[at][line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return rules;
}

test('every host carries the same headers (else run: node tools/hosting-files.mjs)', () => {
  const expected = { '/*': policy.headers, ...Object.fromEntries(policy.noCache.map((p) => [p, { 'Cache-Control': 'no-cache' }])) };
  assert.deepEqual(vercelRules(read('vercel.json')), expected, 'vercel.json');
  assert.deepEqual(headersFileRules(read('app/_headers')), expected, 'app/_headers (Netlify, Cloudflare Pages)');
  assert.equal(read('vercel.json'), JSON.stringify(vercelConfig(policy), null, 2) + '\n');
  assert.equal(read('app/_headers'), headersFile(policy));
  // Netlify takes its headers from app/_headers only, so there is one copy.
  const netlify = read('netlify.toml');
  assert.match(netlify, /^\s*publish = "app"$/m);
  assert.match(netlify, /^\s*command = "node tools\/write-config\.mjs"$/m);
  assert.doesNotMatch(netlify, /\[\[headers\]\]/);
  // Never part of the installed app's saved files.
  assert.ok(!shellFiles().includes('_headers'));
});

test('Vercel builds nothing but config.json and serves the app folder as it is', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.equal(v.framework, null);
  assert.equal(v.buildCommand, 'node tools/write-config.mjs');
  assert.equal(v.outputDirectory, 'app');
  assert.equal(v.rewrites, undefined, 'screens are #/addresses, so no rewrites');
});

test('the Docker image runs the production server, never the dev server with its pretend hosts', () => {
  const docker = read('Dockerfile');
  assert.match(docker, /node tools\/write-config\.mjs && exec node server\/static-server\.js/);
  for (const part of ['package.json', 'app ./app', 'hosting ./hosting', 'tools/write-config.mjs', 'server/static-server.js']) assert.ok(docker.includes(`COPY --chown=node:node ${part}`), part);
  assert.doesNotMatch(docker, /dev-server|dev-sites|test-sites/);
  assert.match(docker, /^USER node$/m);
  assert.doesNotMatch(read('server/static-server.js'), /dev-sites|\/sites\//);
});

test('the production server sends the app with the headers, and nothing else', async (t) => {
  const base0 = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-host-'));
  t.after(() => fs.rmSync(base0, { recursive: true, force: true }));
  const root = path.join(base0, 'app');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(base0, 'reader-outside.txt'), 'outside');
  fs.writeFileSync(`${root}/index.html`, '<!doctype html><title>Serial Reader</title>');
  fs.writeFileSync(`${root}/sw.js`, '// sw');
  fs.writeFileSync(`${root}/_headers`, '/*\n  X: y\n');
  fs.writeFileSync(`${root}/.secret`, 'hidden');
  fs.mkdirSync(`${root}/js`);
  fs.writeFileSync(`${root}/js/main.js`, 'export {};');
  const server = createStaticServer({ root, policy });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (p, init) => fetch(base + p, init);

  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  for (const [k, v] of Object.entries(policy.headers)) assert.equal(home.headers.get(k), v, k);
  for (const p of ['/', '/index.html', '/sw.js', '/js/main.js']) assert.equal((await get(p)).headers.get('cache-control'), 'no-cache', p);
  assert.match((await get('/js/main.js')).headers.get('content-type'), /text\/javascript/);
  const etag = home.headers.get('etag');
  assert.equal((await get('/', { headers: { 'If-None-Match': etag } })).status, 304);
  assert.equal((await get('/', { method: 'HEAD' })).status, 200);
  assert.equal((await get('/', { method: 'POST' })).status, 405);

  // No pretend hosts, no hidden files, nothing outside the folder.
  for (const p of ['/dev-sites', '/sites/saltlantern.example/novel.json', '/_headers', '/.secret', '/../reader-outside.txt', '/%2e%2e/reader-outside.txt', '/js/..%2f..%2freader-outside.txt', '/missing.js']) {
    const res = await get(p);
    assert.equal(res.status, 404, p);
    assert.equal(res.headers.get('content-security-policy'), policy.headers['Content-Security-Policy'], `${p} still has the headers`);
  }
  assert.equal((await get('/%E0%A4%A')).status, 400);
});

test('the README explains every setting and every host', () => {
  const readme = read('README.md');
  for (const [key, name] of SETTINGS) {
    assert.ok(readme.includes(`\`${key}\``), key);
    assert.ok(readme.includes(`\`${name}\``), name);
  }
  for (const host of ['Vercel', 'Netlify', 'Cloudflare Pages', 'GitHub Pages', 'Docker']) assert.ok(readme.includes(host), host);
});
