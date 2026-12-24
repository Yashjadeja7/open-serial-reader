// What a seal tells the reader (permanence §4), through the app's own loading: the four states, what is
// never shown, a new seal, and a moved novel proven by its seal (core 13.2.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadNovel, acceptSeal } from '../app/js/service.js';

const enc = new TextEncoder();
const { subtle } = globalThis.crypto;
const b64 = (buf) => Buffer.from(buf).toString('base64url');

async function newKey(id = 'main', more = {}) {
  const pair = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  return { id, secret: pair.privateKey, entry: { id, type: 'ed25519', public_key: b64(await subtle.exportKey('raw', pair.publicKey)), created: '2026-11-01T00:00:00Z', ...more } };
}
const sealOf = async (text, profileAddress, key) => JSON.stringify({ spec: '1.0', kind: 'signature', key: `${profileAddress}#${key.id}`, algorithm: 'ed25519', signature: b64(await subtle.sign('Ed25519', key.secret, enc.encode(text))), signed: '2026-12-01T00:00:00Z' });

// A website per test, so the app's own saved copies never mix.
let n = 0;
let web = {};
const down = new Set();
globalThis.fetch = async (address) => {
  if (down.has(new URL(address).hostname)) throw new TypeError('offline');
  const text = web[address];
  return new Response(text === undefined ? 'no' : text, { status: text === undefined ? 404 : 200, headers: { 'content-type': 'application/json' } });
};
async function site(key, more = {}) {
  n++;
  const s = { host: `https://n${n}.example`, author: `https://author${n}.example/author.json`, key };
  s.at = `${s.host}/novel.json`;
  s.write = async (change = {}, { by = s.key, keys = [s.key.entry], at = s.at, sealed = true } = {}) => {
    const text = JSON.stringify({ spec: '1.0', kind: 'novel', id: `urn:test:${s.host}`, self: at, title: 'Fox', updated: '2026-12-01T00:00:00Z', authors: [{ name: 'Rhea', profile: s.author }], entries: [], ...more, ...change });
    web[at] = text;
    if (sealed) web[`${at}.sig`] = await sealOf(text, s.author, by);
    else delete web[`${at}.sig`];
    s.profile(keys);
    return text;
  };
  s.profile = (keys, o = {}) => (web[s.author] = JSON.stringify({ spec: '1.0', kind: 'author', self: s.author, name: 'Rhea', novels: [s.at], keys, ...o }));
  await s.write();
  return s;
}
const device = () => ({ pins: {}, newest: {}, known: {} });
const state = async (address, local) => {
  const r = await loadNovel(address, { local });
  return r.error ? `error: ${r.error}` : r.signature.state;
};

test('new to this device: "sealed"; after that: "same seal as last time"', async () => {
  const s = await site(await newKey());
  const local = device();
  assert.equal(await state(s.at, local), 'first');
  assert.deepEqual(local.pins[s.at], [s.key.entry.public_key]);
  await s.write({ title: 'Fox, chapter two' });
  assert.equal(await state(s.at, local), 'same');
});

test('no seal and none before: nothing is said. A web page answered in its place is no seal either', async () => {
  const s = await site(await newKey());
  await s.write({}, { sealed: false });
  assert.equal(await state(s.at, device()), 'unsigned');
  web[`${s.at}.sig`] = '<!doctype html><p>Not found</p>';
  assert.equal(await state(s.at, device()), 'unsigned');
});

// The first time something doesn't fit, the author may just be uploading (4.9). Later, it's said.
const LATER = 11 * 60e3;

test('a seal that was there before and is gone: the sealed copy stays, until the reader goes on without one (4.10)', async () => {
  const s = await site(await newKey());
  const local = device();
  await state(s.at, local);
  await s.write({ title: 'No seal' }, { sealed: false });
  let r = await loadNovel(s.at, { local });
  assert.deepEqual([r.data.title, r.kept, r.signature.state, r.signature.reason], ['Fox', true, 'unknown', 'waiting']);
  r = await loadNovel(s.at, { local, now: Date.now() + LATER });
  assert.deepEqual([r.data.title, r.kept, r.signature.state], ['Fox', true, 'missing']);
  acceptSeal(local, s.at, null);
  r = await loadNovel(s.at, { local });
  assert.deepEqual([r.data.title, r.kept, r.signature.state], ['No seal', false, 'unsigned']);
});

test('a seal that can’t be checked just now: said, and a sealed copy isn’t replaced', async () => {
  const s = await site(await newKey());
  down.add(new URL(s.author).hostname);
  assert.equal(await state(s.at, device()), 'unknown', 'new here, and the author’s page is away');
  const t = await site(await newKey());
  const local = device();
  await state(t.at, local);
  down.add(new URL(t.author).hostname);
  await t.write({ title: 'Fox, chapter two' });
  assert.equal(await state(t.at, local), 'same', 'a remembered key needs no page');
  await t.write({ title: 'Somebody else' }, { by: await newKey('new') });
  const r = await loadNovel(t.at, { local });
  assert.deepEqual([r.data.title, r.kept, r.signature.state], ['Fox, chapter two', true, 'unknown']);
});

test('changed after it was sealed: never shown; the last good copy is, and it isn’t overwritten', async () => {
  const s = await site(await newKey());
  const local = device();
  await state(s.at, local);
  await new Promise((r) => setTimeout(r, 5));
  web[s.at] = web[s.at].replace('Fox', 'Bought by someone else');
  for (const [later, says] of [[0, 'unknown'], [LATER, 'failed']]) {
    const r = await loadNovel(s.at, { local, now: Date.now() + later });
    assert.deepEqual([r.data.title, r.kept, r.signature.state], ['Fox', true, says]);
  }
  await s.write({ title: 'Fox, mended', updated: '2026-12-02T00:00:00Z' });
  const back = await loadNovel(s.at, { local });
  assert.deepEqual([back.data.title, back.kept, back.signature.state], ['Fox, mended', false, 'same']);
  assert.deepEqual(local.doubts, {}, 'and the doubt is forgotten');
});

test('an older file sent again, with its real seal: the newer copy stays (4.4)', async () => {
  const s = await site(await newKey());
  const local = device();
  const old = [web[s.at], web[`${s.at}.sig`]];
  await s.write({ title: 'Fox, chapter two', updated: '2026-12-05T00:00:00Z' });
  await state(s.at, local);
  await new Promise((r) => setTimeout(r, 5));
  [web[s.at], web[`${s.at}.sig`]] = old;
  const r = await loadNovel(s.at, { local });
  assert.deepEqual([r.data.title, r.kept, r.signature.state], ['Fox, chapter two', true, 'same']);
});

test('410 or "gone" without the seal: the sealed copy stays. With it: taken down, and what is saved stays readable', async () => {
  const s = await site(await newKey());
  const local = device();
  await state(s.at, local);
  await s.write({ gone: true }, { sealed: false });
  let r = await loadNovel(s.at, { local });
  assert.deepEqual([r.gone, r.kept, r.data.title], [undefined, true, 'Fox']);
  await s.write({ gone: true });
  r = await loadNovel(s.at, { local });
  assert.deepEqual([r.gone, r.data.title], [true, 'Fox']);
});

test('changed, and never seen here before: not opened at all', async () => {
  const s = await site(await newKey());
  web[s.at] = web[s.at].replace('Fox', 'Fix');
  assert.equal(await state(s.at, device()), 'error: seal-broken');
});

test('a seal by someone who isn’t one of its authors: not opened', async () => {
  const s = await site(await newKey());
  const thief = await newKey();
  web[`https://thief${n}.example/author.json`] = JSON.stringify({ spec: '1.0', kind: 'author', self: `https://thief${n}.example/author.json`, name: 'Thief', keys: [thief.entry] });
  web[`${s.at}.sig`] = await sealOf(web[s.at], `https://thief${n}.example/author.json`, thief);
  assert.equal(await state(s.at, device()), 'error: seal-not-theirs');
});

test('another seal than before is the reader’s to judge; "it’s still them" settles it', async () => {
  const s = await site(await newKey());
  const local = device();
  await state(s.at, local);
  const next = await newKey();
  await s.write({ title: 'Fox?' }, { by: next, keys: [next.entry] });
  const r = await loadNovel(s.at, { local });
  assert.equal(r.signature.state, 'changed');
  assert.deepEqual([local.pins[s.at], r.kept, r.data.title], [[s.key.entry.public_key], true, 'Fox'], 'nothing changes until they say so');
  acceptSeal(local, s.at, r.signature.publicKey);
  assert.equal(await state(s.at, local), 'same');
});

test('a new seal the old one vouches for needs no question', async () => {
  const s = await site(await newKey());
  const local = device();
  await state(s.at, local);
  const next = await newKey('second');
  await s.write({ title: 'Fox, by a new key' }, { by: next, keys: [{ ...s.key.entry, revoked: '2026-12-02T00:00:00Z' }, next.entry] });
  web[`${s.author}.sig`] = await sealOf(web[s.author], s.author, s.key);
  assert.equal(await state(s.at, local), 'same');
  assert.deepEqual(local.pins[s.at], [next.entry.public_key]);
});

test('a move is followed by itself only with a proof the old host can’t make: the same seal, or the author’s page', async () => {
  const s = await site(await newKey());
  const to = `https://new-home${n}.example/novel.json`;
  const local = device();
  await state(s.at, local);
  await s.write({ title: 'Fox', self: to }, { at: to });
  await s.write({ moved_to: to });
  let r = await loadNovel(s.at, { local });
  assert.deepEqual([r.moved.to, r.moved.confirmed, r.fetchedAddress], [to, true, to], 'the seal this device remembers');

  // Whoever took the old address points it at their own novel, with their own seal.
  const t = await site(await newKey());
  const mine = device();
  await state(t.at, mine);
  const thief = await newKey();
  const theirs = `https://thief-home${n}.example/novel.json`;
  const page = `https://thief${n}.example/author.json`;
  web[page] = JSON.stringify({ spec: '1.0', kind: 'author', self: page, name: 'Thief', novels: [theirs], keys: [thief.entry] });
  web[theirs] = JSON.stringify({ spec: '1.0', kind: 'novel', id: `urn:test:${t.host}`, self: theirs, title: 'Fox', authors: [{ name: 'Rhea', profile: page }], entries: [] });
  web[`${theirs}.sig`] = await sealOf(web[theirs], page, thief);
  web[t.at] = JSON.stringify({ ...JSON.parse(web[t.at]), moved_to: theirs, authors: [{ name: 'Rhea', profile: page }] });
  r = await loadNovel(t.at, { local: mine });
  assert.equal(r.moved.confirmed, false, 'a page the old address names only now proves nothing');
  assert.equal(r.kept, true);
  assert.equal(r.signature.state, 'changed');

  // The author's own page, known before the move, lists the new address.
  const u = await site(await newKey());
  const there = `https://moved${n}.example/novel.json`;
  const third = device();
  await state(u.at, third);
  await u.write({ self: there }, { at: there, sealed: false });
  await u.write({ moved_to: there });
  u.profile([u.key.entry], { novels: [there] });
  assert.equal((await loadNovel(u.at, { local: third })).moved.confirmed, true);
});

test('offline: the saved copy opens, with the seal it had', async () => {
  const s = await site(await newKey());
  const local = device();
  await state(s.at, local);
  down.add(new URL(s.at).hostname);
  assert.equal(await state(s.at, local), 'same');
});
