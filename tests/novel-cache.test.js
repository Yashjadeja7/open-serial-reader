// Bug R1: the novel page kept showing the first copy downloaded in a tab, so new chapters and edits
// never appeared until a full reload. Copies are now reused only briefly when the reader opens a novel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { canReuse, REUSE_FOR } from '../app/js/novel-cache.js';
import { MIN_INTERVAL } from '../app/js/checker.js';

const loaded = (at, extra) => ({ loadedAt: at, archivesLoaded: true, ...extra });

test('a copy from moments ago is reused (moving between chapters does not re-ask the host)', () => {
  assert.equal(canReuse(loaded(1000), { now: 1000 + 5000 }), true);
});

test('a copy older than a minute is downloaded again when the reader opens the novel', () => {
  assert.equal(canReuse(loaded(0), { now: REUSE_FOR }), false);
  assert.equal(canReuse(loaded(0), { now: 10 * 60 * 1000 }), false, 'well inside the 15-minute background rule');
});

test('the reader-opens rule is much shorter than the 15-minute background-check rule', () => {
  assert.ok(REUSE_FOR < MIN_INTERVAL);
});

test('fresh: true always downloads again; nothing in memory means download', () => {
  assert.equal(canReuse(loaded(1000), { now: 1001, fresh: true }), false);
  assert.equal(canReuse(undefined, { now: 1 }), false);
});

test('a copy without its older chapters is not reused when they are needed', () => {
  const mainOnly = loaded(1000, { archivesLoaded: false });
  assert.equal(canReuse(mainOnly, { now: 1001, withArchives: true }), false);
  assert.equal(canReuse(mainOnly, { now: 1001 }), true);
});

test('a copy with no download time is never reused', () => {
  assert.equal(canReuse({ archivesLoaded: true }, { now: 1 }), false);
});
