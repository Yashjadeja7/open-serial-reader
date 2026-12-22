// Reading stats and a daily goal: time spent reading (or listening), words read and chapters finished,
// per day, on this device only. Saved in the Library backup file as an extension (spec README, V5),
// so the Library format itself doesn't change. The format is described in docs/reading-stats.md.

export const STATS_EXTENSION = 'https://github.com/Yashjadeja7/open-serial-reader/blob/main/docs/reading-stats.md';
export const KEEP_DAYS = 800; // a little over two years
export const GOALS = [0, 5, 10, 15, 30, 60]; // minutes a day; 0 = no goal
const MAX_DAY_MS = 24 * 3600e3;
const MAX_DAY_WORDS = 2_000_000;
const MAX_FINISHED = 300;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const emptyStats = () => ({ v: 1, goal: 0, days: {} });

// The reader's local calendar day, as YYYY-MM-DD.
export function dayKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// The day before (or n days before) a YYYY-MM-DD day.
export function dayBefore(day, n = 1) {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - n, 12));
}

const num = (x, max) => (Number.isFinite(x) && x > 0 ? Math.min(Math.round(x), max) : 0);

// Anything read from storage or a backup file: only what makes sense is kept.
export function normalizeStats(x, today = dayKey()) {
  const out = emptyStats();
  if (!x || typeof x !== 'object') return out;
  out.goal = GOALS.includes(x.goal) ? x.goal : 0;
  const oldest = dayBefore(today, KEEP_DAYS);
  for (const [day, v] of Object.entries(x.days && typeof x.days === 'object' ? x.days : {})) {
    if (!DAY.test(day) || day < oldest || day > dayBefore(today, -1) || !v || typeof v !== 'object') continue;
    const finished = Array.isArray(v.finished) ? [...new Set(v.finished.filter((f) => typeof f === 'string' && f.length < 2000))].slice(0, MAX_FINISHED) : [];
    const entry = { ms: num(v.ms, MAX_DAY_MS), words: num(v.words, MAX_DAY_WORDS), finished };
    if (entry.ms || entry.words || finished.length) out.days[day] = entry;
  }
  return out;
}

const dayOf = (stats, day) => stats.days[day] || { ms: 0, words: 0, finished: [] };

export function addReading(stats, { day, ms = 0, words = 0 }) {
  const d = dayOf(stats, day);
  return { ...stats, days: { ...stats.days, [day]: { ...d, ms: Math.min(MAX_DAY_MS, d.ms + num(ms, MAX_DAY_MS)), words: Math.min(MAX_DAY_WORDS, d.words + num(words, MAX_DAY_WORDS)) } } };
}

// chapter: "<novel address>#<entry id>"; each chapter counts once a day.
export function addFinished(stats, { day, chapter }) {
  const d = dayOf(stats, day);
  if (d.finished.includes(chapter) || d.finished.length >= MAX_FINISHED) return stats;
  return { ...stats, days: { ...stats.days, [day]: { ...d, finished: [...d.finished, chapter] } } };
}

export const setGoal = (stats, minutes) => ({ ...stats, goal: GOALS.includes(minutes) ? minutes : 0 });

// A day counts for the streak with a minute of reading or a finished chapter.
const counts = (d) => Boolean(d) && (d.ms >= 60e3 || d.finished.length > 0);

// Days in a row up to today (today not read yet doesn't break it), and the longest ever.
export function streak(stats, today = dayKey()) {
  let day = counts(stats.days[today]) ? today : dayBefore(today);
  let current = 0;
  while (counts(stats.days[day])) {
    current++;
    day = dayBefore(day);
  }
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of Object.keys(stats.days).sort()) {
    if (!counts(stats.days[d])) continue;
    run = prev && dayBefore(d) === prev ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return { current, best: Math.max(best, current) };
}

const minutes = (ms) => Math.round(ms / 60e3);

// The last n days, oldest first, for the chart.
export function lastDays(stats, today = dayKey(), n = 7) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = dayBefore(today, i);
    const d = dayOf(stats, day);
    out.push({ day, minutes: minutes(d.ms), words: d.words, chapters: d.finished.length });
  }
  return out;
}

function total(stats, from, to) {
  let ms = 0;
  let words = 0;
  let chapters = 0;
  let days = 0;
  for (const [day, d] of Object.entries(stats.days)) {
    if ((from && day < from) || (to && day > to)) continue;
    ms += d.ms;
    words += d.words;
    chapters += d.finished.length;
    if (counts(d)) days++;
  }
  return { minutes: minutes(ms), words, chapters, days };
}

export function summary(stats, today = dayKey()) {
  const d = dayOf(stats, today);
  const todayMinutes = minutes(d.ms);
  return {
    today: { minutes: todayMinutes, words: d.words, chapters: d.finished.length },
    goal: stats.goal ? { minutes: stats.goal, done: todayMinutes, fraction: Math.min(1, todayMinutes / stats.goal), met: todayMinutes >= stats.goal } : null,
    week: total(stats, dayBefore(today, 6), today),
    month: total(stats, dayBefore(today, 29), today),
    all: total(stats),
    streak: streak(stats, today),
    any: Object.keys(stats.days).length > 0,
  };
}

// Two devices' stats (from a backup file): the larger of each day's numbers, chapters joined.
export function mergeStats(a, b, today = dayKey()) {
  const out = { v: 1, goal: a.goal || b.goal || 0, days: { ...a.days } };
  for (const [day, d] of Object.entries(b.days)) {
    const mine = out.days[day];
    out.days[day] = mine ? { ms: Math.max(mine.ms, d.ms), words: Math.max(mine.words, d.words), finished: [...new Set([...mine.finished, ...d.finished])].slice(0, MAX_FINISHED) } : d;
  }
  return normalizeStats(out, today);
}

// ---------- counting while a chapter is open ----------

// Counts active time (the page is shown, and the reader did something in the last 90 seconds, or it's
// being read aloud or scrolling by itself) and the words passed for the first time on this visit.
// clock and the callbacks are passed in, so this runs without a browser in tests.
export const IDLE_AFTER_MS = 90e3;
export function readingCounter({ totalWords, now = () => Date.now(), visible = () => true, busy = () => false, onAdd }) {
  let lastActive = now();
  let lastTick = now();
  let furthest = null;
  return {
    active() {
      lastActive = now();
    },
    // Every few seconds: the time since the last tick counts if the reader was there.
    tick() {
      const t = now();
      const gap = Math.min(t - lastTick, 60e3); // a sleeping computer doesn't count
      lastTick = t;
      if (gap > 0 && visible() && (busy() || t - lastActive < IDLE_AFTER_MS)) onAdd({ ms: gap });
    },
    // fraction: how far through the chapter (0–1). The first call is where the reader started.
    progress(fraction) {
      if (!Number.isFinite(fraction)) return;
      if (furthest === null) {
        furthest = fraction;
        return;
      }
      if (fraction <= furthest) return;
      const words = Math.round(fraction * (totalWords || 0)) - Math.round(furthest * (totalWords || 0)); // no rounding drift
      furthest = fraction;
      if (words > 0) onAdd({ words });
    },
  };
}
