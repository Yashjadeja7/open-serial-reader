// "Your reading": time, words and chapters per day, the streak and an optional daily goal (stats.js),
// counted on this device while a chapter is open, the small card on the Library, and the screen.

import { h, clear, toast } from './dom.js';
import { link } from './app.js';
import * as S from './stats.js';
import { loadStatsRaw, saveStatsRaw } from './store.js';

export const loadStats = () => S.normalizeStats(loadStatsRaw());

function change(fn) {
  const before = loadStats();
  const after = fn(before);
  if (after === before) return;
  saveStatsRaw(after);
  const was = S.summary(before).goal;
  const now = S.summary(after).goal;
  if (now && now.met && was && !was.met && before.goal === after.goal) toast(`You reached today's goal: ${now.minutes} minutes of reading.`);
}

// For the backup file (views-library.js).
export const exportStats = () => loadStats();
export function importStats(x) {
  if (!x || typeof x !== 'object') return;
  change((s) => S.mergeStats(s, S.normalizeStats(x)));
}

export function minutesWords(m) {
  if (m < 60) return `${m} min`;
  const hours = Math.floor(m / 60);
  return m % 60 ? `${hours} h ${m % 60} min` : `${hours} h`;
}

// While a chapter is open: counts time and words. finished(): the end of the chapter was reached.
export function startCounting({ address, entry, totalWords, busy }) {
  const counter = S.readingCounter({
    totalWords,
    busy,
    visible: () => document.visibilityState === 'visible',
    onAdd: ({ ms, words }) => change((s) => S.addReading(s, { day: S.dayKey(), ms, words })),
  });
  const active = () => counter.active();
  const onHide = () => counter.tick();
  const events = ['scroll', 'keydown', 'pointerdown', 'touchstart', 'wheel'];
  for (const ev of events) window.addEventListener(ev, active, { passive: true });
  document.addEventListener('visibilitychange', onHide);
  const timer = setInterval(() => counter.tick(), 15e3);
  return {
    progress: (f) => counter.progress(f),
    finished: () => change((s) => S.addFinished(s, { day: S.dayKey(), chapter: `${address}#${entry.id}` })),
    stop() {
      counter.tick();
      clearInterval(timer);
      for (const ev of events) window.removeEventListener(ev, active);
      document.removeEventListener('visibilitychange', onHide);
    },
  };
}

// The goal ring: how much of today's goal is done.
function ring(goal, size = 'small') {
  const el = h('span', { class: `goal-ring ${size}${goal.met ? ' met' : ''}`, role: 'img', 'aria-label': `${goal.done} of ${goal.minutes} minutes today` }, h('span', { class: 'goal-ring-inner', 'aria-hidden': 'true' }, goal.met ? '✓' : String(goal.done)));
  el.style.setProperty('--p', String(goal.fraction));
  return el;
}

const streakWords = (n) => (n === 1 ? '1 day in a row' : `${n} days in a row`);

// The small card at the top of the Library (only once there's something to show).
export function readingCard() {
  const stats = loadStats();
  const sum = S.summary(stats);
  if (!sum.any && !sum.goal) return null;
  return h(
    'a',
    { class: 'card reading-card', href: link('stats') },
    sum.goal ? ring(sum.goal) : null,
    h(
      'span',
      { class: 'reading-card-text' },
      h('strong', {}, sum.goal ? (sum.goal.met ? "Today's goal done" : `Today: ${sum.today.minutes} of ${sum.goal.minutes} min`) : `Today: ${minutesWords(sum.today.minutes)}`),
      h('span', { class: 'muted small' }, sum.streak.current ? `🔥 ${streakWords(sum.streak.current)}` : 'Read a little every day to start a streak'),
    ),
    h('span', { class: 'reading-card-more', 'aria-hidden': 'true' }, '›'),
  );
}

const WEEKDAY = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });
const LONG_DAY = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

// Minutes a day for the last week: one column a day, with the goal as a dashed line.
function weekChart(days, goal) {
  const top = Math.max(goal || 0, ...days.map((d) => d.minutes), 10);
  const plot = h('div', { class: 'week-plot' });
  if (goal) {
    const line = h('div', { class: 'goal-line' }, h('span', {}, `Goal ${goal} min`));
    line.style.bottom = `${(goal / top) * 100}%`;
    plot.append(line);
  }
  const today = days.length - 1;
  days.forEach((d, i) => {
    const words = `${LONG_DAY(d.day)}: ${minutesWords(d.minutes)}, ${d.words.toLocaleString()} words, ${d.chapters} chapter${d.chapters === 1 ? '' : 's'}`;
    const bar = h('span', { class: 'week-bar' });
    bar.style.height = d.minutes ? `${Math.max(2, (d.minutes / top) * 100)}%` : '0';
    plot.append(
      h(
        'div',
        { class: `week-col${i === today ? ' today' : ''}`, title: words, role: 'img', 'aria-label': words, tabindex: '0' },
        h('span', { class: 'week-value', 'aria-hidden': 'true' }, d.minutes ? String(d.minutes) : ''),
        bar,
      ),
    );
  });
  const labels = h('div', { class: 'week-labels', 'aria-hidden': 'true' }, days.map((d, i) => h('span', { class: i === today ? 'today' : '' }, i === today ? 'Today' : WEEKDAY(d.day))));
  const table = h(
    'details',
    { class: 'week-table' },
    h('summary', {}, 'Show as a table'),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Day'), h('th', { scope: 'col' }, 'Minutes'), h('th', { scope: 'col' }, 'Words'), h('th', { scope: 'col' }, 'Chapters'))), h('tbody', {}, days.map((d) => h('tr', {}, h('th', { scope: 'row' }, LONG_DAY(d.day)), h('td', {}, String(d.minutes)), h('td', {}, d.words.toLocaleString()), h('td', {}, String(d.chapters)))))),
  );
  return h('figure', { class: 'week-chart' }, h('figcaption', { class: 'small muted' }, 'Minutes a day, last 7 days'), plot, labels, table);
}

const tile = (label, value, more) => h('div', { class: 'stat-tile' }, h('span', { class: 'stat-label' }, label), h('strong', { class: 'stat-value' }, value), more ? h('span', { class: 'muted small' }, more) : null);
const totals = (t) => `${t.words.toLocaleString()} words · ${t.chapters} chapter${t.chapters === 1 ? '' : 's'}`;

export function renderStats(root) {
  const stats = loadStats();
  const sum = S.summary(stats);
  const days = S.lastDays(stats);
  const goals = h(
    'div',
    { class: 'choice-group', role: 'group', 'aria-label': 'Daily goal' },
    S.GOALS.map((g) =>
      h('button', { type: 'button', class: 'choice', 'aria-pressed': String(g === stats.goal), onclick: () => (change((s) => S.setGoal(s, g)), renderStats(root)) }, g ? `${g} min` : 'No goal'),
    ),
  );
  clear(
    root,
    h('h1', {}, 'Your reading'),
    h(
      'section',
      { class: 'card stats-today' },
      sum.goal ? ring(sum.goal, 'big') : null,
      h(
        'div',
        {},
        h('h2', {}, 'Today'),
        h('p', { class: 'stat-big' }, minutesWords(sum.today.minutes), sum.goal ? h('span', { class: 'muted' }, ` of ${sum.goal.minutes} min`) : null),
        h('p', { class: 'muted' }, totals(sum.today)),
        h('p', {}, sum.streak.current ? `🔥 ${streakWords(sum.streak.current)}` : 'No streak yet: read a little today to start one.', sum.streak.best > sum.streak.current ? h('span', { class: 'muted' }, ` · Best: ${sum.streak.best} days`) : null),
      ),
    ),
    h('section', { class: 'card' }, weekChart(days, stats.goal)),
    h('div', { class: 'stat-tiles' }, tile('Last 7 days', minutesWords(sum.week.minutes), totals(sum.week)), tile('Last 30 days', minutesWords(sum.month.minutes), totals(sum.month)), tile('All time', minutesWords(sum.all.minutes), `${totals(sum.all)} · ${sum.all.days} day${sum.all.days === 1 ? '' : 's'} reading`)),
    h('section', { class: 'card form' }, h('h2', {}, 'Daily goal'), h('p', { class: 'muted small' }, 'A gentle target, shown as a ring on your Library. Listening counts too.'), goals),
    h(
      'section',
      { class: 'card' },
      h('h2', {}, 'About these numbers'),
      h('p', { class: 'small' }, "Time counts while a chapter is open and you're reading (or it's being read aloud or scrolling by itself). Words count the first time you pass them on each visit."),
      h('p', { class: 'small' }, 'They stay on this device and are never sent anywhere. Saving your Library in Settings keeps them in the file too.'),
      h(
        'button',
        {
          type: 'button',
          class: 'link-button',
          onclick: () => {
            if (!confirm('Clear your reading history on this device? Your Library is not changed.')) return;
            saveStatsRaw({ ...S.emptyStats(), goal: stats.goal });
            renderStats(root);
          },
        },
        'Clear reading history',
      ),
    ),
  );
}
