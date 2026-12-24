// Library logic: follow, unfollow, reading position, read marks, home sections, export and import.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from '../app/js/library.js';

const A = 'https://saltlantern.example/novel.json';
const B = 'https://tamsinvale.example/glass-orchard/novel.json';
const T1 = '2026-11-01T10:00:00Z';
const T2 = '2026-11-02T10:00:00Z';
const T3 = '2026-11-03T10:00:00Z';
const chapters = [1, 2, 3, 4, 5].map((n) => ({ id: 'c' + n, number: n, published: `2026-10-0${n}T00:00:00Z`, access: 'free' }));

test('follow adds a follow keyed by the public address, with timestamps', () => {
  const lib = L.follow(L.emptyLibrary(), A, { title: 'The Salt Lantern', now: T1 });
  assert.deepEqual(lib.follows, [{ novel: A, title: 'The Salt Lantern', followed: T1, updated: T1 }]);
  assert.ok(L.isFollowing(lib, A));
});

test('functions never change the Library they were given', () => {
  const lib = L.emptyLibrary();
  L.follow(lib, A, { now: T1 });
  assert.equal(lib.follows.length, 0);
});

test('unfollow keeps the record (with progress) so other devices learn about it; re-follow clears it', () => {
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  lib = L.setProgress(lib, A, { entry: 'c2', position: 0.5, now: T1 });
  lib = L.unfollow(lib, A, { now: T2 });
  assert.equal(L.isFollowing(lib, A), false);
  assert.equal(L.findFollow(lib, A).progress.entry, 'c2');
  lib = L.follow(lib, A, { now: T3 });
  assert.ok(L.isFollowing(lib, A));
  assert.equal(L.findFollow(lib, A).unfollowed, undefined);
});

test('reading position is a fraction from 0 to 1, clamped and rounded', () => {
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  lib = L.setProgress(lib, A, { entry: 'c1', position: 1.7, now: T2 });
  assert.deepEqual(L.findFollow(lib, A).progress, { entry: 'c1', position: 1, updated: T2 });
  lib = L.setProgress(lib, A, { entry: 'c1', position: 0.123456, now: T2 });
  assert.equal(L.findFollow(lib, A).progress.position, 0.123);
});

test('reading position also stores the chapter number (readers 3.4); notices have none', () => {
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  lib = L.setProgress(lib, A, { entry: 'c3', position: 0.5, number: 3, now: T2 });
  assert.deepEqual(L.findFollow(lib, A).progress, { entry: 'c3', position: 0.5, updated: T2, number: 3 });
  assert.equal(L.makeProgress({ entry: 'news', position: 0, now: T2 }).number, undefined);
});

test('chapter deleted while being read: the stored number moves the reader to the next one (core 3.2.4)', () => {
  const left = chapters.filter((c) => c.id !== 'c3'); // the author deleted chapter 3
  assert.equal(L.placeAfterDeleted({ entry: 'c3', number: 3 }, left).id, 'c4');
  assert.equal(L.placeAfterDeleted({ entry: 'c3', number: 3 }, chapters), null, 'still there: nothing to do');
  assert.equal(L.placeAfterDeleted({ entry: 'c3' }, left).id, 'c1', 'older Libraries without a number: start of the novel');
});

test('right after an import, "new" means published after the follow time (readers 3.2)', () => {
  const imported = L.importLibrary(L.emptyLibrary(), { spec: '1.0', kind: 'library', follows: [{ novel: A, followed: '2026-10-03T12:00:00Z', updated: T1 }] }, { now: T2 }).library;
  assert.deepEqual(L.newEntries(L.findFollow(imported, A), chapters, undefined).map((e) => e.id), ['c4', 'c5']);
});

test('reading chapters in order uses read_through and keeps the follow small', () => {
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  for (const c of chapters.slice(0, 3)) lib = L.markRead(lib, A, c, chapters, { now: T2 });
  const f = L.findFollow(lib, A);
  assert.equal(f.read_through, 3);
  assert.equal(f.read, undefined);
});

test('reading out of order goes in `read`, then folds into read_through when the gap closes', () => {
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  lib = L.markRead(lib, A, chapters[2], chapters, { now: T2 }); // chapter 3 first
  assert.deepEqual(L.findFollow(lib, A).read, ['c3']);
  assert.equal(L.findFollow(lib, A).read_through, undefined);
  lib = L.markRead(lib, A, chapters[0], chapters, { now: T2 });
  lib = L.markRead(lib, A, chapters[1], chapters, { now: T2 });
  assert.equal(L.findFollow(lib, A).read_through, 3);
  assert.equal(L.findFollow(lib, A).read, undefined);
});

test('extras are always remembered by id, never through read_through', () => {
  const extra = { id: 'side', type: 'extra', number: 1.5, access: 'free' };
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  lib = L.markRead(lib, A, extra, [...chapters, extra], { now: T2 });
  assert.deepEqual(L.findFollow(lib, A).read, ['side']);
  assert.ok(L.isRead(L.findFollow(lib, A), extra));
});

test('a reader 1,350 chapters in still has a follow under 1 KB', () => {
  const many = Array.from({ length: 1400 }, (_, i) => ({ id: 'ch-' + i, number: i + 1, access: 'free' }));
  let lib = L.follow(L.emptyLibrary(), A, { title: 'Long', now: T1 });
  lib = { ...lib, follows: [{ ...lib.follows[0], read_through: 1349 }] };
  lib = L.markRead(lib, A, many[1349], many, { now: T2 });
  assert.equal(L.findFollow(lib, A).read_through, 1350);
  assert.ok(JSON.stringify(L.findFollow(lib, A)).length < 1024);
});

test('New chapters: ids not seen last time; without a record, published after following', () => {
  const f = { novel: A, followed: '2026-10-02T12:00:00Z' };
  assert.deepEqual(L.newEntries(f, chapters, null).map((e) => e.id), ['c3', 'c4', 'c5']);
  const seen = L.updateSeen(null, chapters.slice(0, 4));
  assert.deepEqual(L.newEntries(f, chapters, seen).map((e) => e.id), ['c5']);
  assert.deepEqual(L.newEntries({ ...f, read_through: 5 }, chapters, null), [], 'already read is not new');
});

test('seen ids are remembered even when older entries move into an archive', () => {
  let seen = L.updateSeen(null, chapters);
  seen = L.updateSeen(seen, chapters.slice(3)); // only the main file was loaded this time
  assert.deepEqual(L.newEntries({ novel: A }, chapters, seen), []);
});

test('Unlocked: entries from the private copy, and entries that just turned free', () => {
  const locked = { id: 'c6', number: 6, access: 'locked' };
  let seen = L.updateSeen(null, [...chapters, locked]);
  const nowFree = { ...locked, access: 'free', contentAddress: 'x' };
  seen = L.updateSeen(seen, [...chapters, nowFree]);
  assert.deepEqual(seen.turnedFree, ['c6']);
  const bought = { id: 'c7', number: 7, access: 'locked', fromPrivate: true, contentAddress: 'y' };
  const draft = { id: 'd', number: 8, access: 'locked', fromPrivate: true, draft: true, contentAddress: 'z' };
  assert.deepEqual(L.unlockedEntries({ novel: A }, [...chapters, nowFree, bought, draft], seen).map((e) => e.id), ['c6', 'c7']);
});

test('Continue reading: followed novels with a place, most recent first', () => {
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  lib = L.follow(lib, B, { now: T1 });
  lib = L.setProgress(lib, A, { entry: 'c1', position: 0.2, now: T1 });
  lib = L.setProgress(lib, B, { entry: 'x', position: 0.2, now: T2 });
  assert.deepEqual(L.continueReading(lib).map((f) => f.novel), [B, A]);
  lib = L.unfollow(lib, B, { now: T3 });
  assert.deepEqual(L.continueReading(lib).map((f) => f.novel), [A]);
});

test('personal link: stored with its own timestamp, which only changes when the link changes', () => {
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  lib = L.setPrivate(lib, A, 'https://saltlantern.example/r/abc/novel.json', { now: T2 });
  lib = L.setPrivate(lib, A, 'https://saltlantern.example/r/abc/novel.json', { now: T3 });
  assert.equal(L.findFollow(lib, A).private_updated, T2);
});

test('a confirmed move switches the follow and keeps the old address and progress', () => {
  let lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  lib = L.setProgress(lib, A, { entry: 'c3', position: 0.4, now: T1 });
  lib = L.applyMove(lib, A, 'https://new.example/novel.json', { now: T2 });
  const f = L.findFollow(lib, A);
  assert.equal(f.novel, 'https://new.example/novel.json');
  assert.deepEqual(f.previous, [A]);
  assert.equal(f.progress.entry, 'c3');
  assert.equal(L.findFollow(lib, 'https://new.example/novel.json'), f);
});

test('authors: follow and unfollow by profile', () => {
  let lib = L.followAuthor(L.emptyLibrary(), 'https://tamsinvale.example/author.json', { name: 'Tamsin Vale', now: T1 });
  assert.ok(L.isFollowingAuthor(lib, 'https://tamsinvale.example/author.json'));
  lib = L.unfollowAuthor(lib, 'https://tamsinvale.example/author.json', { now: T2 });
  assert.equal(L.isFollowingAuthor(lib, 'https://tamsinvale.example/author.json'), false);
});

test('export is a library.json file with this app named', () => {
  const lib = L.follow(L.emptyLibrary(), A, { now: T1 });
  const out = L.exportLibrary(lib, { now: T2 });
  assert.equal(out.kind, 'library');
  assert.equal(out.spec, '1.0');
  assert.equal(out.exported, T2);
  assert.equal(out.app.name, L.APP_INFO.name);
});

test('import MERGES: keeps the newer place, the personal link, and follows from both sides', () => {
  let mine = L.follow(L.emptyLibrary(), A, { title: 'The Salt Lantern', now: '2026-11-28T00:00:00Z' });
  mine = L.setProgress(mine, A, { entry: 'what-ilse-kept', position: 0.1, now: '2026-11-29T00:00:00Z' });
  const example = JSON.parse(fs.readFileSync(new URL('./fixtures/library-export.json', import.meta.url), 'utf8'));
  const result = L.importLibrary(mine, example, { now: '2026-11-29T12:00:00Z' });
  const f = L.findFollow(result.library, A);
  assert.equal(f.progress.entry, 'what-ilse-kept', 'newer place wins');
  assert.equal(f.private, 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json', 'personal link kept');
  assert.equal(f.read_through, 1, 'finished chapters kept');
  assert.equal(result.added, 0, 'nothing new is followed');
  assert.ok(L.findFollow(result.library, B), 'the Glass Orchard record arrives (as unfollowed)');
  assert.equal(L.isFollowing(result.library, B), false);
  assert.equal(result.library.authors.length, 1);
});

test('import refuses files that are not a Library, and newer major versions', () => {
  assert.equal(L.importLibrary(L.emptyLibrary(), { kind: 'novel', spec: '1.0' }, { now: T1 }).error, 'not-a-library');
  assert.equal(L.importLibrary(L.emptyLibrary(), { kind: 'library', spec: '2.0', follows: [] }, { now: T1 }).error, 'needs-update');
  assert.equal(L.importLibrary(L.emptyLibrary(), null, { now: T1 }).error, 'not-a-library');
});

test('importing the same file twice changes nothing more', () => {
  const example = JSON.parse(fs.readFileSync(new URL('./fixtures/library-export.json', import.meta.url), 'utf8'));
  const once = L.importLibrary(L.emptyLibrary(), example, { now: T3 }).library;
  const twice = L.importLibrary(once, example, { now: T3 }).library;
  assert.deepEqual(twice, once);
});

// If the spec repo is next to this one, check our export against the official Library schema.
test('export passes the spec repo Library schema (skipped if the spec repo is not next to this one)', async (t) => {
  const specRoot = new URL('../../Web novel/', import.meta.url);
  if (!fs.existsSync(new URL('node_modules/ajv', specRoot))) return t.skip('spec repo or its packages not found');
  const { createRequire } = await import('node:module');
  const require = createRequire(new URL('package.json', specRoot));
  const { validate } = require('./tools/lib/schemas.js');
  let lib = L.follow(L.emptyLibrary(), A, { title: 'The Salt Lantern', now: T1 });
  lib = L.setProgress(lib, A, { entry: 'c1', position: 0.5, number: 1, now: T2 });
  lib = L.setPrivate(lib, A, 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json', { now: T2 });
  lib = L.markRead(lib, A, chapters[0], chapters, { now: T2 });
  assert.equal(L.findFollow(lib, A).progress.number, 1);
  lib = L.followAuthor(lib, 'https://tamsinvale.example/author.json', { name: 'Tamsin Vale', now: T1 });
  assert.deepEqual(validate(L.exportLibrary(lib, { now: T3 })), []);
});

test('import keeps other apps\u2019 extensions (readers 8.10) but never puts this app\u2019s stats into the Library', () => {
  const STATS = 'https://github.com/Yashjadeja7/open-serial-reader/blob/main/docs/reading-stats.md';
  const OTHER = 'https://other-app.example/ext/v1';
  const file = { spec: '1.0', kind: 'library', exported: T1, follows: [{ novel: A, followed: T1, updated: T1 }], extensions: { [OTHER]: { theme: 'sepia' }, [STATS]: { days: 3 }, 'not-an-address': 1 } };
  const { library } = L.importLibrary(L.emptyLibrary(), file, { now: T2 });
  assert.deepEqual(library.extensions, { [OTHER]: { theme: 'sepia' } });
  assert.deepEqual(L.exportLibrary(library, { now: T2 }).extensions, { [OTHER]: { theme: 'sepia' } }, 'saved again, the other app\u2019s data goes with it');
  assert.equal('extensions' in L.exportLibrary(L.emptyLibrary(), { now: T2 }), false, 'nothing to keep: no extensions field');
});
