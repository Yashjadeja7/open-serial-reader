// "Your reading" (stats.js): days, time and words, chapters once a day, streaks, the goal, merging two
// devices' numbers from a backup, cleaning what comes from storage, and counting while a chapter is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../app/js/stats.js';
import * as L from '../app/js/library.js';

const TODAY = '2026-12-22';

test('days are the reader’s own calendar days', () => {
  assert.equal(S.dayKey(new Date(2026, 11, 22, 23, 59)), '2026-12-22');
  assert.equal(S.dayKey(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
  assert.equal(S.dayBefore('2026-03-01'), '2026-02-28');
  assert.equal(S.dayBefore('2026-01-01', 1), '2025-12-31');
  assert.equal(S.dayBefore(TODAY, -1), '2026-12-23');
});

test('time and words add up; each chapter counts once a day', () => {
  let s = S.emptyStats();
  s = S.addReading(s, { day: TODAY, ms: 90e3, words: 300 });
  s = S.addReading(s, { day: TODAY, ms: 30e3 });
  s = S.addFinished(s, { day: TODAY, chapter: 'https://x.example/novel.json#c1' });
  s = S.addFinished(s, { day: TODAY, chapter: 'https://x.example/novel.json#c1' });
  s = S.addFinished(s, { day: TODAY, chapter: 'https://x.example/novel.json#c2' });
  assert.deepEqual(s.days[TODAY], { ms: 120e3, words: 300, finished: ['https://x.example/novel.json#c1', 'https://x.example/novel.json#c2'] });
  const sum = S.summary(s, TODAY);
  assert.deepEqual(sum.today, { minutes: 2, words: 300, chapters: 2 });
  assert.equal(sum.goal, null);
  assert.equal(S.addReading(s, { day: TODAY, ms: -5 }).days[TODAY].ms, 120e3, 'never negative');
});

test('streaks: today not read yet keeps yesterday’s streak; a gap breaks it; the best is kept', () => {
  let s = S.emptyStats();
  for (const d of ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-19', '2026-12-20', '2026-12-21']) s = S.addReading(s, { day: d, ms: 5 * 60e3 });
  s = S.addReading(s, { day: '2026-12-18', ms: 30e3 }); // under a minute: doesn't count
  assert.deepEqual(S.streak(s, TODAY), { current: 3, best: 4 });
  s = S.addFinished(s, { day: TODAY, chapter: 'a#1' }); // a finished chapter counts even if quick
  assert.deepEqual(S.streak(s, TODAY), { current: 4, best: 4 });
  assert.deepEqual(S.streak(s, '2026-12-25'), { current: 0, best: 4 });
});

test('the daily goal and the last 7 days', () => {
  let s = S.setGoal(S.emptyStats(), 15);
  s = S.addReading(s, { day: TODAY, ms: 6 * 60e3 });
  assert.deepEqual(S.summary(s, TODAY).goal, { minutes: 15, done: 6, fraction: 0.4, met: false });
  s = S.addReading(s, { day: TODAY, ms: 10 * 60e3 });
  assert.equal(S.summary(s, TODAY).goal.met, true);
  assert.equal(S.summary(s, TODAY).goal.fraction, 1);
  assert.equal(S.setGoal(s, 17).goal, 0, 'only the offered goals');
  const week = S.lastDays(s, TODAY);
  assert.equal(week.length, 7);
  assert.equal(week[0].day, '2026-12-16');
  assert.deepEqual(week[6], { day: TODAY, minutes: 16, words: 0, chapters: 0 });
});

test('two devices from a backup: the larger of each day’s numbers, chapters joined', () => {
  let phone = S.addReading(S.emptyStats(), { day: TODAY, ms: 10 * 60e3, words: 2000 });
  phone = S.addFinished(phone, { day: TODAY, chapter: 'a#1' });
  let laptop = S.setGoal(S.addReading(S.emptyStats(), { day: TODAY, ms: 4 * 60e3, words: 3000 }), 30);
  laptop = S.addFinished(S.addReading(laptop, { day: '2026-12-01', ms: 60e3 }), { day: TODAY, chapter: 'a#2' });
  const both = S.mergeStats(phone, laptop, TODAY);
  assert.deepEqual(both.days[TODAY], { ms: 10 * 60e3, words: 3000, finished: ['a#1', 'a#2'] });
  assert.equal(both.days['2026-12-01'].ms, 60e3);
  assert.equal(both.goal, 30);
  assert.deepEqual(S.mergeStats(both, both, TODAY), both, 'merging again changes nothing');
});

test('what comes from storage or a file is cleaned: bad days, numbers and very old days are left out', () => {
  const s = S.normalizeStats(
    {
      goal: 'lots',
      days: {
        [TODAY]: { ms: 1e12, words: 'many', finished: ['a#1', 'a#1', 5] },
        'not-a-day': { ms: 5 },
        '2020-01-01': { ms: 60e3 },
        '2027-06-01': { ms: 60e3 },
        '2026-12-20': { ms: 0, words: 0, finished: [] },
      },
    },
    TODAY,
  );
  assert.deepEqual(s, { v: 1, goal: 0, days: { [TODAY]: { ms: 24 * 3600e3, words: 0, finished: ['a#1'] } } });
  assert.deepEqual(S.normalizeStats(null), S.emptyStats());
});

test('counting while a chapter is open: active time only, words passed the first time', () => {
  let t = 0;
  const added = [];
  let shown = true;
  let busy = false;
  const c = S.readingCounter({ totalWords: 2000, now: () => t, visible: () => shown, busy: () => busy, onAdd: (x) => added.push(x) });
  c.progress(0.25); // where the reader started
  t = 15e3;
  c.tick();
  t = 30e3;
  c.progress(0.5);
  c.tick();
  assert.deepEqual(added, [{ ms: 15e3 }, { words: 500 }, { ms: 15e3 }]);
  c.progress(0.4); // back up: nothing new
  t = 30e3 + S.IDLE_AFTER_MS + 1;
  c.tick(); // nobody there for 90 seconds
  assert.equal(added.length, 3);
  busy = true; // read aloud
  t += 15e3;
  c.tick();
  assert.deepEqual(added.at(-1), { ms: 15e3 });
  shown = false;
  t += 15e3;
  c.tick();
  assert.equal(added.length, 4, 'not while the page is hidden');
  shown = true;
  c.active();
  t += 10 * 3600e3; // the computer slept
  c.tick();
  assert.deepEqual(added.at(-1), { ms: 60e3 }, 'at most a minute between ticks');
});

test('the backup file keeps the Library format: stats ride in an extension, and the Library merge ignores it', () => {
  const lib = L.exportLibrary(L.emptyLibrary(), { now: '2026-12-22T10:00:00Z' });
  const file = { ...lib, extensions: { [S.STATS_EXTENSION]: S.addReading(S.emptyStats(), { day: TODAY, ms: 60e3 }) } };
  assert.match(S.STATS_EXTENSION, /^https:\/\//);
  const back = L.importLibrary(L.emptyLibrary(), JSON.parse(JSON.stringify(file)), { now: '2026-12-22T10:00:00Z' });
  assert.ok(!back.error);
  assert.equal(back.library.extensions, undefined, 'the stats never go into the Library itself (or to an account)');
  assert.ok(fs.existsSync(new URL('../docs/reading-stats.md', import.meta.url)), 'the extension is described where its address points');
});
