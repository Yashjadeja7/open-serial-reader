// You: the streak and the week, then every setting one tap away, each on a small screen of its own.

import { h, clear, toast } from './dom.js';
import { icon } from './icons.js';
import { state, now, link, message, updateLibrary, updateSettings, getNovel } from './app.js';
import { notificationsAvailable, badgeAvailable, permission, backgroundChecks, turnOn, turnOff, saveWatchList, showBadge } from './alerts.js';
import * as L from './library.js';
import { parseJson } from './net.js';
import { STATS_EXTENSION } from './stats.js';
import { readingOverview, historySection, exportStats, importStats } from './views-stats.js';
import { accountSection, signedIn } from './views-account.js';
import { storageSection } from './views-storage.js';
import { readingSettingsCard } from './views-display.js';
import { marksCount } from './views-marks.js';
import { checkFollowed } from './views-library.js';
import { voices, speechAvailable, onVoicesChanged } from './speech.js';
import { canInstall, install, isInstalled, installsFromShareMenu, onInstallChange } from './pwa.js';
import { canKeepScreenOn } from './screen.js';

const THEME_NAMES = { system: 'Auto', light: 'Light', sepia: 'Sepia', dark: 'Dark', black: 'Black' };

export function renderYou(root) {
  const s = state.settings;
  const account = signedIn();
  const row = (name, label, href, value) => h('a', { href }, icon(name), label, value ? h('span', { class: 'value' }, value) : null, icon('right', value ? '' : 'end'));
  const set = (name, label, section, value) => row(name, label, link('settings', { s: section }), value);
  const marks = marksCount();
  clear(
    root,
    h('div', { class: 'page-head' }, h('h1', {}, 'You')),
    readingOverview(() => renderYou(root)),
    h(
      'div',
      { class: 'menus' },
      h('nav', { class: 'menu', 'aria-label': 'Your things' }, h('h2', { class: 'menu-title' }, 'Yours'), row('users', 'Clubs', '#/clubs'), row('highlighter', 'Highlights and notes', link('marks'), marks ? String(marks) : ''), set('cloud', 'Sync your Library', 'account', account ? 'On' : 'Off'), set('save', 'Back up', 'backup'), set('download', 'Offline chapters', 'storage')),
      h('nav', { class: 'menu', 'aria-label': 'Settings' }, h('h2', { class: 'menu-title' }, 'Settings'), set('type', 'Text and theme', 'look', THEME_NAMES[s.theme]), set('book', 'Reading', 'reading'), set('headphones', 'Listening', 'listen'), set('bell', 'New chapter alerts', 'alerts', s.alerts && permission() === 'granted' ? 'On' : 'Off'), set('phone', 'App', 'app'), row('info', 'About Serial Reader', '#/about')),
    ),
  );
}

// ---------- one setting screen at a time (#/settings?s=…) ----------

const PAGES = {
  look: ['Text and theme', () => [readingSettingsCard()]],
  reading: ['Reading', readingPage],
  listen: ['Listening', listenPage],
  alerts: ['New chapter alerts', () => [alertsSection()]],
  account: ['Sync your Library', () => [accountSection()]],
  storage: ['Offline chapters', () => [storageSection()]],
  backup: ['Back up', (redraw) => [backupSection(redraw)]],
  app: ['App', appPage],
};

export function renderSettings(root, params) {
  const page = PAGES[params.s];
  if (!page) return renderYou(root);
  const [title, build] = page;
  clear(root, h('div', { class: 'narrow settings-page' }, h('div', { class: 'page-head' }, h('a', { class: 'back-link', href: '#/you', 'aria-label': 'Back to You' }, icon('back')), h('h1', {}, title)), build(() => renderSettings(root, params))));
}

const check = (label, key) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.settings[key], onchange: (ev) => updateSettings({ [key]: ev.target.checked }) }), label);
const select = (name, value, options, onchange) => h('select', { name, onchange: (ev) => onchange(ev.target.value) }, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));

function readingPage(redraw) {
  const s = state.settings;
  return [
    h(
      'section',
      { class: 'card form' },
      check('Show pictures', 'pictures'),
      canKeepScreenOn() ? check('Keep the screen on while reading', 'keepScreenOn') : null,
      check('Show stories for adults (18+)', 'showAdult'),
      h('label', {}, 'Show prices in ', select('currency', s.currency, [['', 'My region'], ['INR', 'Indian rupees'], ['USD', 'US dollars'], ['EUR', 'Euros'], ['GBP', 'British pounds']], (v) => updateSettings({ currency: v }))),
      matchMedia('(hover: hover) and (pointer: fine)').matches ? h('p', { class: 'muted small' }, 'While reading, press ', h('kbd', {}, '?'), ' for keyboard shortcuts.') : null,
    ),
    historySection(redraw),
  ];
}

function listenPage() {
  const s = state.settings;
  const voiceSelect = h('select', { name: 'voice', onchange: (ev) => updateSettings({ voice: ev.target.value }) });
  const fillVoices = () => clear(voiceSelect, h('option', { value: '' }, "Match the story's language"), voices().map((v) => h('option', { value: v.name, selected: v.name === s.voice }, `${v.name} (${v.lang})`)));
  fillVoices();
  onVoicesChanged(fillVoices);
  return [
    h(
      'section',
      { class: 'card form' },
      speechAvailable() ? null : h('p', { class: 'problem' }, "This browser can't read aloud."),
      check('Keep going into the next chapter', 'listenContinue'),
      check("Also read the author's notes", 'readNotesAloud'),
      h('label', {}, 'Voice ', voiceSelect),
      h('label', {}, 'Speed ', h('input', { type: 'range', min: '0.6', max: '2', step: '0.1', value: s.rate, oninput: (ev) => updateSettings({ rate: Number(ev.target.value) }) })),
    ),
  ];
}

function appPage() {
  const status = h('p', { class: 'muted', 'aria-live': 'polite' });
  return [
    installSection(),
    h('section', { class: 'card form' }, h('h2', {}, 'Follow buttons'), h('p', {}, "Let Follow buttons on authors' websites open here."), h('button', { type: 'button', onclick: () => registerFollowLinks(status) }, 'Open Follow buttons with this app'), status),
  ];
}

// New chapter alerts: asked for only when the reader presses the button (alerts.js).
function alertsSection() {
  const body = h('div', {});
  const status = h('p', { class: 'small', role: 'status' });
  const draw = async () => {
    const on = state.settings.alerts && permission() === 'granted';
    const bg = on ? await backgroundChecks() : null;
    clear(
      body,
      !notificationsAvailable()
        ? h('p', {}, "This browser can't show alerts. New chapters still show up in your Library.")
        : on
          ? [
              h('p', { class: 'signed' }, icon('check'), ' Alerts are on'),
              h('p', { class: 'muted small' }, bg === 'background' ? "Your device checks the novels you follow about twice a day, straight with each author's site, even when the app is closed." : "This browser only lets the app check while it's open (in any tab). Installed from Chrome or Edge, it can also check when it's closed."),
              h('button', { type: 'button', onclick: async () => { await turnOff(); status.textContent = 'Alerts are off.'; draw(); } }, 'Turn off alerts'),
            ]
          : permission() === 'denied'
            ? h('p', {}, "Alerts are blocked for this app. To get them, allow notifications for this site in your browser's settings, then come back here.")
            : [
                h('p', {}, 'A notification when a story you follow has a new chapter. Your device does the checking; nothing about you is sent anywhere.'),
                h('button', { type: 'button', class: 'primary', onclick: async () => {
                  const r = await turnOn();
                  status.textContent = r.ok ? '' : r.error === 'blocked' ? 'Alerts were blocked. You can allow them in your browser settings.' : r.error === 'unsupported' ? "This browser can't show alerts." : 'Alerts stay off.';
                  draw();
                } }, 'Turn on alerts'),
              ],
      badgeAvailable() ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.settings.alertsBadge !== false, onchange: (ev) => { updateSettings({ alertsBadge: ev.target.checked }); if (!ev.target.checked) showBadge(0); saveWatchList(); } }), 'Show the number of new chapters on the app icon') : null,
    );
  };
  draw();
  return h('section', { class: 'card form' }, h('h2', {}, 'New chapter alerts'), body, status);
}

// Installing gives the app its own icon and window, and makes it open without internet.
function installSection() {
  if (isInstalled()) return h('section', { class: 'card' }, h('p', { class: 'signed' }, icon('check'), ' Installed on this device'));
  const body = h('div', {});
  const draw = () =>
    clear(
      body,
      canInstall()
        ? h('button', { type: 'button', class: 'primary', onclick: () => install() }, 'Install app')
        : installsFromShareMenu()
          ? h('p', {}, 'On iPhone or iPad: in Safari, tap ', h('strong', {}, 'Share'), ', then ', h('strong', {}, 'Add to Home Screen'), '.')
          : h('p', { class: 'muted small' }, "If your browser offers it, use its menu: Install app, or Add to Home screen. Some browsers can't install apps."),
    );
  draw();
  const stop = onInstallChange(() => (body.isConnected ? draw() : stop()));
  return h('section', { class: 'card' }, h('h2', {}, 'Install the app'), h('p', {}, 'Put Serial Reader on your home screen. It opens even without internet.'), body);
}

function registerFollowLinks(status) {
  try {
    navigator.registerProtocolHandler('web+openserial', `${location.origin}${location.pathname}#/open?link=%s`);
    clear(status, 'Done. Your browser may ask you to confirm.');
  } catch {
    clear(status, h('span', { class: 'problem' }, "This browser doesn't allow that."));
  }
}

// ---------- saving the Library as a file (readers §5) ----------

function backupSection(redraw) {
  const status = h('p', { class: 'muted', 'aria-live': 'polite' });
  return h(
    'section',
    { class: 'card backup' },
    h('h2', {}, 'Back up your Library'),
    h('p', {}, 'One file with your stories, places, highlights and shelves. Open it in any reader app that uses Open Serial.'),
    h('p', { class: 'warning' }, 'Keep it private, like a password: it includes the links to chapters you unlocked.'),
    h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'primary', onclick: exportLibraryFile }, icon('download'), 'Save my Library'), h('label', { class: 'button' }, 'Add a saved Library', h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', onchange: (ev) => importLibraryFile(ev.target.files[0], status, redraw) }))),
    status,
  );
}

export function exportLibraryFile() {
  // Reading stats ride along as an extension keyed by this app's own address (spec README, V5).
  const base = L.exportLibrary(state.lib, { now: now() });
  const data = { ...base, extensions: { ...(base.extensions || {}), [STATS_EXTENSION]: exportStats() } };
  const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'library.json' });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

export async function importLibraryFile(file, status, redraw) {
  if (!file) return;
  const incoming = parseJson(await file.text());
  const result = L.importLibrary(state.lib, incoming, { now: now() });
  if (result.error) {
    clear(status, h('span', { class: 'problem' }, message(result.error)));
    return;
  }
  importStats(incoming.extensions && incoming.extensions[STATS_EXTENSION]);
  // Import merges, never replaces (5.3).
  const before = new Map(state.lib.follows.map((f) => [f.novel, f.private]));
  updateLibrary(() => result.library);
  state.novels.clear();
  toast(`Library merged. ${result.added} new novel${result.added === 1 ? '' : 's'} added; you now have ${result.total}.`);
  // Reload novels that are new, or whose personal link just arrived, so Unlocked is right straight away.
  for (const f of L.followedNovels(state.lib)) if (!before.has(f.novel) || before.get(f.novel) !== f.private) await getNovel(f.novel, { fresh: true });
  await checkFollowed(false);
  redraw();
}
