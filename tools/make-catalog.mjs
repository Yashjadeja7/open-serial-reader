// Builds the local test catalog: test-sites/library.example/catalog.json (+ .sig) and its maintainer
// profile, from the novels in test-sites/ and the spec repo's example novel.
//
//   node tools/make-catalog.mjs
//
// It's signed with the spec repo's PUBLIC example key (tools/lib/integrity.js exampleKey): fine for
// tests, never for real catalogs. Uses the spec repo's own summarize() and toCatalog().

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = path.resolve(ROOT, process.env.SPEC_REPO || '../Web novel');
const require = createRequire(path.join(SPEC, 'package.json'));
const { summarize, Index, toCatalog } = require('./tools/lib/directory.js');
const { exampleKey, sign } = require('./tools/lib/integrity.js');

const HOST = 'https://library.example';
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const novels = [
  [path.join(SPEC, 'examples/the-salt-lantern/novel.json'), [path.join(SPEC, 'examples/the-salt-lantern/archive-001.json')], { followers: 1240, ratings: { average: 4.6, count: 38 } }, true],
  [path.join(SPEC, 'examples/tamsin-vale/glass-orchard/novel.json'), [], { followers: 85 }, false],
  [path.join(ROOT, 'test-sites/austen.example/pride-and-prejudice/novel.json'), ['archive-001.json', 'archive-002.json'].map((a) => path.join(ROOT, 'test-sites/austen.example/pride-and-prejudice', a)), { followers: 980, ratings: { average: 4.8, count: 210 } }, false],
  [path.join(ROOT, 'test-sites/carroll.example/alice/novel.json'), [], { followers: 640, ratings: { average: 4.5, count: 96 } }, false],
  [path.join(ROOT, 'test-sites/wells.example/the-war-of-the-worlds/novel.json'), [], { followers: 410, ratings: { average: 4.3, count: 52 } }, false],
  [path.join(ROOT, 'test-sites/wells.example/the-time-machine/novel.json'), [], { followers: 350, ratings: { average: 4.2, count: 4 } }, false],
  [path.join(ROOT, 'test-sites/shelley.example/frankenstein/novel.json'), [], { followers: 520, ratings: { average: 4.4, count: 61 } }, false],
  [path.join(ROOT, 'test-sites/doyle.example/the-adventures-of-sherlock-holmes/novel.json'), [], { followers: 760, ratings: { average: 4.7, count: 130 } }, false],
];

const index = new Index();
for (const [file, archives, stats, signed] of novels) index.add(summarize(read(file), { archives: archives.map(read), stats, signed }));

const key = exampleKey();
const outDir = path.join(ROOT, 'test-sites/library.example');
const profile = {
  spec: '1.0',
  kind: 'author',
  self: `${HOST}/catalog-maintainer.json`,
  name: 'Test library catalog',
  bio: 'Maintains the local test catalog. Signed with the public example key: for testing only.',
  novels: [],
  keys: [{ id: 'main', type: 'ed25519', public_key: key.publicKeyB64, created: '2026-11-01T00:00:00Z' }],
};
const catalog = {
  ...toCatalog(index, {
    self: `${HOST}/catalog.json`,
    name: 'Test library catalog',
    description: 'Classic novels and a new serial, for testing the Discover tab on this computer.',
    maintainer: { name: 'Test library', profile: profile.self },
    languages: ['en'],
    updated: '2026-11-29T00:00:00Z',
  }),
  signature: 'catalog.json.sig',
};
fs.writeFileSync(path.join(outDir, 'catalog-maintainer.json'), JSON.stringify(profile, null, 2) + '\n');
const bytes = Buffer.from(JSON.stringify(catalog, null, 2) + '\n');
fs.writeFileSync(path.join(outDir, 'catalog.json'), bytes);
fs.writeFileSync(path.join(outDir, 'catalog.json.sig'), JSON.stringify({ spec: '1.0', kind: 'signature', key: `${profile.self}#main`, algorithm: 'ed25519', signature: sign(bytes, key.privateKey), signed: '2026-11-29T00:00:00Z' }, null, 2) + '\n');
console.log(`${catalog.total} novels; add it with: ${HOST}/catalog.json#key=${key.publicKeyB64}`);
