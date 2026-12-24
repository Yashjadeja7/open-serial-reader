// Checking files are genuine, polite update checks, ZIP bundles and permanent copies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hash, checkHash, verifySignature, isOlderThanSeen } from '../app/js/permanence.js';
import { canCheck, afterCheck, nextCheck, MIN_INTERVAL, MAX_BACKOFF } from '../app/js/checker.js';
import { writeZip, readZip, safePath, crc32 } from '../app/js/zip.js';
import { collectPublicFiles, verifyCopy, relativePath } from '../app/js/copies.js';
import { fakeFetch, example, exampleSites, specExamplesAvailable } from './helpers.js';

const skip = !specExamplesAvailable() && 'spec repo examples not found';
const enc = new TextEncoder();
const PROFILE = 'https://tamsinvale.example/author.json';
const read = (p) => JSON.parse(new TextDecoder().decode(example(p)));

test('hash: sha256 in the browser format; matches the example archive', { skip }, async () => {
  const novel = read('the-salt-lantern/novel.json');
  assert.equal(await hash(example('the-salt-lantern/archive-001.json')), novel.archives[0].hash);
  assert.equal(await checkHash(enc.encode('x'), null), null);
  assert.equal(await checkHash(enc.encode('x'), 'sha256-AAAA'), false);
});

test('every example chapter matches its content_hash', { skip }, async () => {
  const files = [read('the-salt-lantern/novel.json'), read('the-salt-lantern/archive-001.json')];
  for (const f of files) for (const e of f.entries) if (e.content_hash) assert.ok(await checkHash(example('the-salt-lantern/' + e.content), e.content_hash), e.id);
});

const sigArgs = () => ({ profile: read('tamsin-vale/author.json'), profileAddress: PROFILE, allowedProfiles: [PROFILE] });

test('signature: the example novel is genuine; one changed byte breaks it', { skip }, async () => {
  const bytes = new Uint8Array(example('the-salt-lantern/novel.json'));
  const sig = read('the-salt-lantern/novel.json.sig');
  assert.equal((await verifySignature(bytes, sig, sigArgs())).ok, true);
  const tampered = bytes.slice();
  tampered[200] ^= 1;
  assert.equal((await verifySignature(tampered, sig, sigArgs())).reason, 'signature-mismatch');
});

test('signature: pinned key required afterwards; revoked keys, unknown algorithms, non-authors', { skip }, async () => {
  const bytes = new Uint8Array(example('the-salt-lantern/novel.json'));
  const sig = read('the-salt-lantern/novel.json.sig');
  const changed = await verifySignature(bytes, sig, { ...sigArgs(), pinned: ['someOtherKey'] });
  assert.equal(changed.keyChanged, true);
  const revokedProfile = read('tamsin-vale/author.json');
  revokedProfile.keys[0].revoked = '2026-11-20T00:00:00Z';
  assert.equal((await verifySignature(bytes, sig, { ...sigArgs(), profile: revokedProfile })).reason, 'key-revoked');
  const future = await verifySignature(bytes, { ...sig, algorithm: 'quantum-2030' }, sigArgs());
  assert.equal(future.unknown, true, '"can\'t check" is not "invalid"');
  assert.equal((await verifySignature(bytes, sig, { ...sigArgs(), allowedProfiles: ['https://mirror.example/author.json'] })).reason, 'signer-not-an-author');
});

test('no going back in time (permanence 4.4)', () => {
  assert.equal(isOlderThanSeen({ updated: '2026-11-01T00:00:00Z' }, '2026-11-02T00:00:00Z'), true);
  assert.equal(isOlderThanSeen({ updated: '2026-11-03T00:00:00Z' }, '2026-11-02T00:00:00Z'), false);
  assert.equal(isOlderThanSeen({}, '2026-11-02T00:00:00Z'), false);
});

test('checking: at most once every 15 minutes', () => {
  const s = afterCheck({}, { ok: true, status: 200 }, 0);
  assert.equal(canCheck(s, MIN_INTERVAL - 1), false);
  assert.equal(canCheck(s, MIN_INTERVAL), true);
});

test('checking: 429/503 waits for Retry-After; failures double the wait up to a day', () => {
  const s = afterCheck({}, { ok: false, status: 503, retryAfter: 3600 }, 0);
  assert.equal(s.nextAllowed, 3600 * 1000);
  let t = afterCheck({}, { ok: false, status: 500 }, 0);
  const waits = [t.nextAllowed];
  for (let i = 0; i < 12; i++) {
    t = afterCheck(t, { ok: false, status: 500 }, 0);
    waits.push(t.nextAllowed);
  }
  assert.equal(waits[1], waits[0] * 2);
  assert.equal(Math.max(...waits), MAX_BACKOFF);
});

test('checking: 404 is retried for 30 days, then "not available"; 410 or gone stops checks', () => {
  const day = 86400000;
  let s = afterCheck({}, { ok: false, status: 404 }, 0);
  assert.equal(s.status, 'retrying');
  s = afterCheck(s, { ok: false, status: 404 }, 31 * day);
  assert.equal(s.status, 'unavailable');
  assert.equal(afterCheck({}, { ok: false, status: 410 }, 0).status, 'gone');
  const gone = afterCheck({}, { ok: true, status: 200 }, 0, { gone: true });
  assert.equal(canCheck(gone, 10 ** 12), false);
});

test('zip: round trip, CRC, unsafe paths refused', async () => {
  const files = new Map([['novel.json', enc.encode('{"a":1}')], ['chapters/one.md', enc.encode('Hello ✓')]]);
  const back = await readZip(writeZip(files));
  assert.deepEqual([...back.keys()], ['novel.json', 'chapters/one.md']);
  assert.equal(new TextDecoder().decode(back.get('chapters/one.md')), 'Hello ✓');
  assert.equal(crc32(enc.encode('123456789')), 0xcbf43926);
  for (const bad of ['../x', '/etc/passwd', 'a\\b', 'C:/x', 'a/../b']) assert.equal(safePath(bad), false, bad);
  await assert.rejects(readZip(enc.encode('not a zip at all')), /not-a-zip/);
});

test('zip: reads compressed (deflate) files made by other tools', async () => {
  // A ZIP with one deflated file "a.txt" = "hello hello hello", built with the browser's own compressor.
  const data = enc.encode('hello hello hello');
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const packed = new Uint8Array(await new Response(stream).arrayBuffer());
  const plain = writeZip(new Map([['a.txt', data]]));
  // Swap the stored data for the deflated data and fix the headers.
  const name = 5;
  const out = new Uint8Array(plain.length - data.length + packed.length);
  out.set(plain.subarray(0, 30 + name));
  out.set(packed, 30 + name);
  out.set(plain.subarray(30 + name + data.length), 30 + name + packed.length);
  const v = new DataView(out.buffer);
  v.setUint16(8, 8, true);
  v.setUint32(18, packed.length, true);
  const cd = 30 + name + packed.length;
  v.setUint16(cd + 10, 8, true);
  v.setUint32(cd + 20, packed.length, true);
  v.setUint32(out.length - 22 + 16, cd, true);
  const back = await readZip(out);
  assert.equal(new TextDecoder().decode(back.get('a.txt')), 'hello hello hello');
});

test('relative paths stay inside the novel folder', () => {
  assert.equal(relativePath('https://h.example/n/chapters/1.md', 'https://h.example/n/novel.json'), 'chapters/1.md');
  assert.equal(relativePath('https://h.example/other/1.md', 'https://h.example/n/novel.json'), null);
  assert.equal(relativePath('https://evil.example/n/1.md', 'https://h.example/n/novel.json'), null);
});

test('permanent copy: collects every public file and nothing private', { skip }, async () => {
  const { files, missing } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  assert.deepEqual(missing, []);
  for (const p of ['novel.json', 'novel.json.sig', 'archive-001.json', 'glossary.json', 'cover.svg', 'chapters/001-low-tide.md', 'chapters/images/bell.svg', 'notices/schedule.md']) assert.ok(files.has(p), p);
  assert.ok(![...files.keys()].some((p) => p.includes('private') || p.includes('/r/')));
});

const localState = () => ({ pins: {}, newest: {} });
const profile = async () => ({ address: PROFILE, profile: read('tamsin-vale/author.json') });

test('the longer a novel has been quiet, the longer until the next check; an announced chapter is looked for when it is due (12.3)', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const hour = 3600e3;
  const ago = (h) => new Date(now - h * hour).toISOString();
  const wait = (data) => (nextCheck(data, now) - now) / 60e3;
  assert.equal(wait({ updated: ago(1) }), 15);
  assert.equal(wait({ updated: ago(24) }), 60);
  assert.equal(wait({ updated: ago(24 * 365) }), 24 * 60);
  assert.equal(wait({ updated: ago(24 * 365), entries: [{ published: ago(48) }] }), 120);
  assert.equal(wait({ updated: ago(24 * 365), upcoming: [{ published: new Date(now + 3 * hour).toISOString() }] }), 181);
  assert.equal(wait({}), 15, 'nothing to go by');
  assert.equal(wait({ updated: '2099-01-01T00:00:00Z' }), 15, 'a wrong clock');
});

test('permanent copy: a signed copy is accepted, pins the key, and keeps its home address', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const local = localState();
  const r = await verifyCopy(files, { local, getProfile: profile });
  assert.equal(r.how, 'signature');
  assert.equal(r.address, 'https://saltlantern.example/novel.json');
  assert.equal(Object.values(local.pins)[0][0], 'icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8');
  assert.deepEqual(r.dropped, []);
});

test('permanent copy: altered chapter is dropped; altered novel file is refused', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const bad = new Map(files);
  bad.set('chapters/001-low-tide.md', enc.encode('Rewritten by someone else.'));
  const r = await verifyCopy(bad, { local: localState(), getProfile: profile });
  assert.deepEqual(r.dropped, ['chapters/001-low-tide.md', 'archive-001.json'].filter((p) => r.dropped.includes(p)));
  assert.ok(r.dropped.includes('chapters/001-low-tide.md'));
  const worse = new Map(files);
  worse.set('novel.json', enc.encode(new TextDecoder().decode(files.get('novel.json')).replace('marsh town', 'swamp town')));
  assert.equal((await verifyCopy(worse, { local: localState(), getProfile: profile })).error, 'copy-signature-failed');
});

test('permanent copy: other key than the pinned one, older than seen, or unsigned unknown copy: refused', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const home = 'https://saltlantern.example/novel.json';
  assert.equal((await verifyCopy(files, { local: { pins: { [home]: ['otherKey'] }, newest: {} }, getProfile: profile })).error, 'copy-key-changed');
  assert.equal((await verifyCopy(files, { local: { pins: {}, newest: { [home]: '2030-01-01T00:00:00Z' } }, getProfile: profile })).error, 'older-copy');
  const unsigned = new Map(files);
  unsigned.delete('novel.json.sig');
  const text = new TextDecoder().decode(files.get('novel.json'));
  assert.equal((await verifyCopy(unsigned, { local: localState(), getProfile: profile, trusted: () => text })).how, 'matches-trusted');
});

// ---------- permanence 5.2.1a and 5.3.1a (added after the end-to-end tests) ----------

const offline = async () => ({ error: 'fetch-failed' });

test('5.2.1a: an unsigned copy of a new novel is "unchecked": openable only with a warning, never genuine', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const unsigned = new Map(files);
  unsigned.delete('novel.json.sig');
  const local = localState();
  const r = await verifyCopy(unsigned, { local, getProfile: profile });
  assert.equal(r.how, 'unchecked');
  assert.equal(r.uncheckedReason, 'unsigned');
  assert.deepEqual(local.pins, {}, 'nothing pinned');
  assert.deepEqual(local.newest, {}, 'an unchecked copy never moves "newest seen" forward');
});

test('5.2.1a: an unchecked copy never replaces a version this device already has', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const changed = new Map(files);
  changed.delete('novel.json.sig');
  changed.set('novel.json', enc.encode(new TextDecoder().decode(files.get('novel.json')).replace('marsh town', 'swamp town')));
  const r = await verifyCopy(changed, { local: localState(), getProfile: profile, trusted: () => new TextDecoder().decode(files.get('novel.json')) });
  assert.equal(r.error, 'copy-unchecked-have-one');
});

test('5.2.1a: signed, but offline the first time with no author file in the copy: unchecked, not refused', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const noAuthor = new Map([...files].filter(([p]) => !p.startsWith('author/')));
  const r = await verifyCopy(noAuthor, { local: localState(), getProfile: offline });
  assert.equal(r.how, 'unchecked');
  assert.equal(r.uncheckedReason, 'no-profile');
});

test('5.3.1a: copies include the author profile under author/', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  assert.ok(files.has('author/author.json'));
  assert.equal(JSON.parse(new TextDecoder().decode(files.get('author/author.json'))).self, PROFILE);
});

test('5.3.1a: offline the first time, the bundled author profile checks the signature and pins the key', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const local = localState();
  const r = await verifyCopy(files, { local, getProfile: offline });
  assert.equal(r.how, 'signature');
  assert.equal(Object.values(local.pins)[0][0], 'icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8');
  assert.ok(![...r.accepted.keys()].some((p) => p.startsWith('author/')), 'the profile only helps the check; it is not kept as a novel file');
});

test('5.3.1a: a bundled profile with a different key changes nothing: the remembered key decides', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const fake = JSON.parse(new TextDecoder().decode(files.get('author/author.json')));
  fake.keys = [{ id: 'main', type: 'ed25519', public_key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', created: '2026-11-01T00:00:00Z' }];
  const swapped = new Map(files);
  swapped.set('author/author.json', enc.encode(JSON.stringify(fake)));
  const home = 'https://saltlantern.example/novel.json';
  const local = { pins: { [home]: ['icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8'] }, newest: {} };
  assert.equal((await verifyCopy(swapped, { local, getProfile: offline })).how, 'signature');
  assert.deepEqual(local.pins[home], ['icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8']);
  assert.equal((await verifyCopy(swapped, { local: { pins: { [home]: ['another'] }, newest: {} }, getProfile: offline })).error, 'copy-signature-failed');
});

test('a signature in an unknown future format is "unchecked", not "changed" (4.6)', { skip }, async () => {
  const { files } = await collectPublicFiles('https://saltlantern.example/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  const sig = JSON.parse(new TextDecoder().decode(files.get('novel.json.sig')));
  const future = new Map(files);
  future.set('novel.json.sig', enc.encode(JSON.stringify({ ...sig, algorithm: 'quantum-2030' })));
  const r = await verifyCopy(future, { local: localState(), getProfile: profile });
  assert.equal(r.how, 'unchecked');
  assert.equal(r.uncheckedReason, 'cannot-check');
});

// The `signature` hint (core 2.1): signed here with the spec repo's public example key.
test('signature hint: copies fetch and check the signature where the hint says', { skip }, async (t) => {
  const specRoot = new URL('../../Web novel/', import.meta.url);
  const { createRequire } = await import('node:module');
  let integrity;
  try {
    integrity = createRequire(new URL('package.json', specRoot))('./tools/lib/integrity.js');
  } catch {
    return t.skip('spec repo tools not found');
  }
  const key = integrity.exampleKey();
  const novel = { spec: '1.0', kind: 'novel', id: 'urn:uuid:11111111-2222-4333-8444-555555555555', self: 'https://hint.example/n/novel.json', title: 'Hinted', signature: 'sigs/novel.sig', authors: [{ name: 'Tamsin Vale', profile: PROFILE }], updated: '2026-11-29T00:00:00Z', entries: [] };
  const bytes = enc.encode(JSON.stringify(novel));
  const sig = { spec: '1.0', kind: 'signature', key: PROFILE + '#main', algorithm: 'ed25519', signature: integrity.sign(bytes, key.privateKey), signed: '2026-11-29T00:00:00Z' };
  const sites = { ...exampleSites(), 'https://hint.example/n/novel.json': { bytes }, 'https://hint.example/n/sigs/novel.sig': JSON.stringify(sig) };
  const { files } = await collectPublicFiles('https://hint.example/n/novel.json', { fetchFile: fakeFetch(sites) });
  assert.ok(files.has('sigs/novel.sig'));
  assert.ok(!files.has('novel.json.sig'));
  const r = await verifyCopy(files, { local: localState(), getProfile: profile });
  assert.equal(r.how, 'signature');
});
