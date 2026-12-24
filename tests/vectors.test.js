// The standard's shared test files (tests/vectors/, copied from the spec repo), run against this app's own
// code. Serial Markdown has its own file: text-view.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mergeLibraries } from '../app/js/lib/library-merge.js';
import { shareLink, parseShareLink, parseFollowLink, takeCampaign } from '../app/js/lib/share.js';
import { moveConfirmed, finalAddress } from '../app/js/lib/moves.js';
import { hash, verifySignature, newKeysAccepted } from '../app/js/permanence.js';
import { followMoves, moveConfirmedByProfile } from '../app/js/novel.js';
import { fakeFetch } from './helpers.js';

const load = (name) => JSON.parse(fs.readFileSync(new URL(`./vectors/${name}.json`, import.meta.url), 'utf8'));
const bytes = (text) => new TextEncoder().encode(text);

const spec = new URL('../../Web novel/tests/vectors/', import.meta.url);
test('these files are the spec’s own', { skip: !fs.existsSync(spec) }, () => {
  for (const f of fs.readdirSync(new URL('./vectors/', import.meta.url))) assert.equal(fs.readFileSync(new URL(`./vectors/${f}`, import.meta.url), 'utf8'), fs.readFileSync(new URL(f, spec), 'utf8'), f);
});

const LIB = load('library-merge');
for (const c of LIB.cases) {
  test(`merge: ${c.name}`, () => {
    const ab = mergeLibraries(c.a, c.b, { now: LIB.now });
    for (const m of [ab, mergeLibraries(c.b, c.a, { now: LIB.now }), mergeLibraries(ab, ab, { now: LIB.now })]) for (const [k, v] of Object.entries(c.expect)) assert.deepEqual(m[k], v, k);
  });
}

const LINKS = load('links');
for (const c of LINKS.share) test(`share: ${c.name}`, () => assert.equal(shareLink(c.novel, { entry: c.entry, paragraph: c.paragraph }), c.link));
for (const c of LINKS.open) {
  test(`open: ${c.name}`, () => {
    const at = c.link.startsWith('web+openserial:') ? parseFollowLink(c.link) : c.link;
    if (c.address === null) return assert.equal(at, null);
    const { address, entry, paragraph } = parseShareLink(at);
    assert.deepEqual({ address, entry, paragraph }, { address: c.address, entry: c.entry, paragraph: c.paragraph });
  });
}
for (const c of LINKS.campaign) test(`campaign: ${c.name}`, () => assert.deepEqual(takeCampaign(c.link), { link: c.saved, campaign: c.campaign }));

const SIG = load('signatures');
test('fingerprints of exact bytes', async () => {
  for (const h of SIG.hashes) assert.equal(await hash(bytes(h.text)), h.hash, JSON.stringify(h.text));
});
for (const c of SIG.files) {
  test(`seal: ${c.name}`, async () => {
    const at = c.signature.key.split('#')[0];
    const r = await verifySignature(bytes(c.file), c.signature, { profile: c.profile, profileAddress: c.profile && c.profile.self, allowedProfiles: [at], pinned: c.pinned });
    assert.equal(r.ok ? 'ok' : r.unknown ? 'cannot-check' : r.keyChanged ? 'new-key' : 'refuse', c.expect, r.reason);
  });
}
for (const c of SIG.new_keys) {
  test(`new keys: ${c.name}`, async () => {
    const profile = JSON.parse(c.profile);
    const r = await newKeysAccepted(bytes(c.profile), c.signature, profile, profile.self, { pinned: c.pinned, newest: c.newest });
    assert.deepEqual(r, c.expect);
  });
}

const MOVES = load('moves');
for (const c of MOVES.cases) {
  test(`move: ${c.name}`, async () => {
    assert.equal(moveConfirmed(c).confirmed, c.confirmed);
    if (c.seal === 'pinned') return; // that proof is checked in seal.test.js, through loadNovel
    const page = c.profile && c.profile.self;
    const fetchFile = fakeFetch(page ? { [page]: JSON.stringify({ spec: '1.0', kind: 'author', ...c.profile }) } : {});
    assert.equal(await moveConfirmedByProfile(c.from, c.to, page ? [page] : [], { fetchFile }), c.confirmed);
  });
}
for (const c of MOVES.chains) {
  test(`moves in a row: ${c.name}`, async () => {
    assert.equal(finalAddress(c.start, (a) => c.points_to[a] || null), c.final);
    const at = (n) => `https://${n}.example/novel.json`;
    const file = (n) => ({ spec: '1.0', kind: 'novel', title: n, ...(c.points_to[n] ? { moved_to: at(c.points_to[n]) } : {}) });
    const all = [...new Set([c.start, ...Object.entries(c.points_to).flat()])];
    const got = await followMoves(at(c.start), file(c.start), { fetchFile: fakeFetch(Object.fromEntries(all.map((n) => [at(n), JSON.stringify(file(n))]))) });
    if (c.final === null) assert.ok(got.problem, 'stops, and says so');
    else assert.deepEqual([got.address, got.problem], [at(c.final), undefined]);
  });
}
