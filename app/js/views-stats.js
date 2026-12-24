// "Your reading": time, words and chapters per day, the streak and an optional daily goal (stats.js),
// counted on this device while a chapter is open, and shown on Home, in the top bar and under You.

import { h, clear, toast } from './dom.js';
import { icon } from './icons.js';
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
  const el = h('span', { class: `goal-ring ${size}${goal.met ? ' met' : ''}`, role: 'img', 'aria-label': `${goal.done} of ${goal.minutes} minutes today` }, h('span', { class: 'goal-ring-inner', 'aria-hidden': 'true' }, goal.met ? icon('check') : String(goal.done)));
  el.style.setProperty('--p', String(goal.fraction));
  return el;
}

const read = (d) => d.minutes > 0 || d.chapters > 0;
const NARROW = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' });
const daysWords = (n) => `${n} day${n === 1 ? '' : 's'}`;

// Home: the streak and this week, a tick for every day with some reading in it.
export function weekStrip() {
  const stats = loadStats();
  const { streak } = S.summary(stats);
  const days = S.lastDays(stats);
  return h(
    'a',
    { class: 'week-strip', href: '#/you', 'aria-label': `Reading streak: ${daysWords(streak.current)}` },
    h('span', { class: `flame${streak.current ? '' : ' cold'}` }, icon('flame'), String(streak.current)),
    h('span', { class: 'week-days', 'aria-hidden': 'true' }, days.map((d, i) => h('span', { class: [read(d) ? 'done' : '', i === 6 ? 'today' : ''].filter(Boolean).join(' ') }, h('i', {}, read(d) ? icon('check') : null), NARROW(d.day)))),
  );
}

// The little flame in the top bar, once there is a streak to keep.
export function drawStreakChip(el) {
  const n = S.summary(loadStats()).streak.current;
  el.hidden = !n;
  el.setAttribute('aria-label', `Reading streak: ${daysWords(n)}`);
  clear(el, icon('flame'), String(n));
}

const WEEKDAY = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });
const LONG_DAY = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

// Minutes a day for the last week: one column a day, with the goal as a dashed line.
function weekChart(days, goal) {
  const top = Math.max(goal || 0, ...days.map((d) => d.minutes), 10);
  const plot = h('div', { class: 'week-plot' });
  if (goal) {
    const line = h('div', { class: 'goal-line' });
    line.style.bottom = `${(goal / top) * 86}%`;
    plot.append(line);
  }
  const today = days.length - 1;
  days.forEach((d, i) => {
    const words = `${LONG_DAY(d.day)}: ${minutesWords(d.minutes)}, ${d.words.toLocaleString()} words, ${d.chapters} chapter${d.chapters === 1 ? '' : 's'}`;
    const bar = h('span', { class: 'week-bar' });
    bar.style.height = d.minutes ? `${Math.max(6, (d.minutes / top) * 86)}%` : '';
    plot.append(
      h(
        'div',
        { class: `week-col${i === today ? ' today' : ''}${d.minutes ? ' has' : ''}`, title: words, role: 'img', 'aria-label': words, tabindex: '0' },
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
  return h('figure', { class: 'week-chart' }, h('figcaption', { class: 'small muted' }, goal ? `Minutes a day, goal ${goal}` : 'Minutes a day'), plot, labels, table);
}

const total = (value, label) => h('div', {}, h('strong', {}, value), h('span', {}, label));

// The reading part of "You": the streak, the week, the totals and the goal. redraw: show it all again.
export function readingOverview(redraw) {
  const stats = loadStats();
  const sum = S.summary(stats);
  const days = S.lastDays(stats);
  const { current, best } = sum.streak;
  const goals = h(
    'div',
    { class: 'choice-group', role: 'group', 'aria-label': 'Daily goal' },
    S.GOALS.map((g) => h('button', { type: 'button', class: 'choice', 'aria-pressed': String(g === stats.goal), onclick: () => (change((s) => S.setGoal(s, g)), redraw()) }, g ? `${g} min` : 'Off')),
  );
  return [
    h(
      'section',
      { class: 'you-hero' },
      h('div', { class: `you-streak${current ? '' : ' cold'}` }, icon('flame'), h('div', {}, h('strong', {}, String(current)), h('span', {}, current ? `day${current === 1 ? '' : 's'} in a row${best > current ? ` · best ${best}` : ''}` : best ? `Read today to start again. Best: ${daysWords(best)}` : 'Read today to start a streak'))),
      days.some((d) => d.minutes) ? weekChart(days, stats.goal) : null,
    ),
    sum.any ? h('div', { class: 'stat-line' }, total(minutesWords(sum.all.minutes), 'read'), total(String(sum.all.chapters), sum.all.chapters === 1 ? 'chapter' : 'chapters'), total(sum.all.words >= 1000 ? `${Math.round(sum.all.words / 1000)}k` : String(sum.all.words), 'words')) : null,
    h('section', {}, h('h2', { class: 'menu-title' }, 'Daily goal'), sum.goal ? h('div', { class: 'goal-row' }, ring(sum.goal), h('span', {}, sum.goal.met ? 'Done for today' : `${sum.goal.done} of ${sum.goal.minutes} min today`)) : null, goals),
  ];
}

// Settings: what is counted, and clearing it.
export function historySection(redraw) {
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, 'Reading history'),
    h('p', {}, "Time counts while a chapter is open and you're reading or listening. It stays on this device, and in your backup file."),
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          if (!confirm('Clear your reading history on this device? Your Library is not changed.')) return;
          saveStatsRaw({ ...S.emptyStats(), goal: loadStats().goal });
          toast('Reading history cleared.');
          redraw();
        },
      },
      'Clear reading history',
    ),
  );
}
