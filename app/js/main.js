// Starting the app and switching screens. Each screen's code is fetched when it is first shown (the
// service worker keeps all of it on the device after the first visit), so one file that doesn't arrive
// takes away one screen, not the app.

import { state, applySettings, currentRoute, updateSettings, openLists } from './app.js';
import { loadTestHosts } from './net.js';
import { prepareFiles, loadSettings } from './store.js';
import { startPwa, sharedLink, install, canInstall, onInstallChange } from './pwa.js';
import { closeSheet } from './sheet.js';
import { shownTheme, isDarkTheme } from './reading-settings.js';
import { withDefaults, lastConfig, rememberConfig } from './config.js';
import { writingDesk } from './preview.js';
import { showKeptPictures } from './pictures.js';
import { h, clear, toast } from './dom.js';
import { land, isLanding } from './away.js';

const root = document.getElementById('main');

const clubs = () => import('./views-clubs.js');
const marks = () => import('./views-marks.js');
const you = () => import('./views-you.js');
const library = () => import('./views-library.js');
const novel = () => import('./views-novel.js');
const reader = () => import('./views-reader.js').then((m) => ((leaveReader = m.leaveReader), m));
let leaveReader = () => {};

// Screen -> where its code is, and the function that draws it.
const ROUTES = {
  home: [() => import('./views-home.js'), 'renderHome'],
  lines: [() => import('./views-lines.js'), 'renderLines'],
  discover: [() => import('./views-discover.js'), 'renderDiscover'],
  library: [library, 'renderLibrary'],
  open: [library, 'renderOpen'],
  list: [library, 'renderList'],
  novel: [novel, 'renderNovel'],
  author: [novel, 'renderAuthor'],
  read: [reader, 'renderReader'],
  marks: [marks, 'renderMarks'],
  shelf: [marks, 'renderShelf'],
  you: [you, 'renderYou'],
  settings: [you, 'renderSettings'],
  stats: [you, 'renderYou'], // the address older versions used
  clubs: [clubs, 'renderClubs'],
  club: [clubs, 'renderClub'],
  join: [clubs, 'renderJoin'],
  sources: [clubs, 'renderClubs'], // the address older versions used
  preview: [() => import('./views-preview.js'), 'renderPreview'],
  connected: [() => import('./views-connect.js'), 'renderConnected'],
  'signed-in': [() => import('./views-account.js'), 'renderSignedIn'],
};
const routeOf = (name) => ROUTES[name] || ROUTES.home;

// Which tab a screen belongs to.
const TAB = { home: 'home', lines: 'home', discover: 'discover', sources: 'discover', clubs: 'discover', club: 'discover', join: 'discover', library: 'library', open: 'library', list: 'library', shelf: 'library', you: 'you', settings: 'you', stats: 'you', marks: 'you' };

// The front page (words in index.html, stories from views-welcome.js) shows at the plain address for someone new, and at #/about.
function showWelcome() {
  const page = document.documentElement;
  const wanted = currentRoute().route === 'about' || (location.hash.length < 2 && page.dataset.start === 'welcome');
  page.dataset.start = wanted ? 'welcome' : 'app';
  if (wanted) return true;
  try {
    localStorage.setItem('osr.visited', '1');
  } catch {
    /* storage blocked: the front page shows again next time */
  }
  return false;
}

async function show() {
  const { route, params } = currentRoute();
  leaveReader();
  closeSheet();
  document.body.classList.remove('lines-open');
  if (showWelcome()) {
    root.replaceChildren();
    window.scrollTo(0, 0);
    // Its words are in index.html; the parts with stories in them step aside if they can't be shown.
    return import('./views-welcome.js').then((m) => m.drawWelcome()).catch(() => document.querySelectorAll('.welcome [data-part]:not(p)').forEach((el) => el.closest('section').classList.add('no-picture')));
  }
  for (const a of document.querySelectorAll('.app-nav a')) a.setAttribute('aria-current', a.dataset.route === TAB[route] ? 'page' : 'false');
  const [load, name] = routeOf(route);
  // Every screen draws into an element of its own: a slow one that finishes after the reader has moved
  // on draws into thin air, not over the next screen.
  const screen = document.createElement('div');
  screen.className = 'screen';
  root.replaceChildren(screen);
  const slow = setTimeout(() => screen.childNodes.length || clear(screen, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Opening…')), 400);
  let views = null;
  try {
    views = await load();
    if (!screen.isConnected) return;
    clear(screen);
    await views[name](screen, params);
  } catch (e) {
    console.error(e);
    clear(screen, h('div', { class: 'empty', role: 'alert' }, h('strong', {}, views ? 'Something went wrong on this screen' : 'This part of the app didn’t load'), views ? 'Your Library and your places are safe.' : 'Check your connection, then reload.', h('div', {}, h('button', { type: 'button', class: 'primary', onclick: () => location.reload() }, 'Reload'))));
  } finally {
    clearTimeout(slow);
  }
  if (!screen.isConnected) return;
  if (route !== 'read') window.scrollTo(0, 0);
  root.focus({ preventScroll: true });
  import('./views-stats.js').then((m) => m.drawStreakChip(document.getElementById('streak')), () => {});
}

// Back from signing in or buying, the browser may bring this page back as it was left, with the Library
// from before. It starts again then.
window.addEventListener('pageshow', (ev) => ev.persisted && isLanding() && location.reload());

async function start() {
  const words = land();
  if (location.hash.length > 1) routeOf(currentRoute().route)[0]().catch(() => {}); // meanwhile
  // Back from the author's site after buying, restoring or signing in (connect flow): the one-time
  // code leaves the address bar at once. Otherwise a link shared into the app from another app
  // (share_target) opens like a pasted link.
  // (If the code for that doesn't load, the address stays as it is and boot.js offers to reload.)
  const returned = /[?&]state=/.test(location.search) ? (await import('./views-connect.js')).takeReturn(location.search) : null;
  const shared = returned ? null : sharedLink(location.search);
  if (location.search) history.replaceState(null, '', location.pathname + (returned || (shared ? `#/open?link=${encodeURIComponent(shared)}` : location.hash)));
  const installButton = document.getElementById('install-app');
  installButton.addEventListener('click', () => install());
  onInstallChange(() => (installButton.hidden = !canInstall()));
  startPwa();
  showKeptPictures(document);
  applySettings();
  prepareFiles(); // opens saved copies (and moves any an older version kept in localStorage)
  // Settings from whoever hosts this copy of the app: config.json next to index.html, else the defaults
  // (config.js). After the first visit the app starts with the ones it had, and looks for changes meanwhile.
  const asked = fetch('config.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(rememberConfig, () => null);
  const lists = openLists(); // what's known about the novels in the Library (lists.js)
  const hosts = loadTestHosts();
  state.config = withDefaults(lastConfig() ?? (await asked));
  const desk = writingDesk(state.config);
  for (const el of document.querySelectorAll('[data-desk]')) desk ? (el.href = desk) : el.closest('section').remove();
  state.testHosts = await hosts;
  await lists;
  // Keep the look in step if the reader changes it in another tab.
  window.addEventListener('storage', (ev) => {
    if (ev.key !== 'osr.settings') return;
    const before = state.settings;
    state.settings = loadSettings();
    applySettings();
    const changed = Object.keys(state.settings).filter((k) => before[k] !== state.settings[k]);
    if (changed.length) window.dispatchEvent(new CustomEvent('osr-settings', { detail: changed }));
  });
  window.addEventListener('hashchange', show);
  window.addEventListener('osr-synced', () => {
    if (['home', 'library', 'list'].includes(currentRoute().route)) show();
  });
  // One tap to switch between light and dark (Settings also offers "same as my device").
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const dark = isDarkTheme(shownTheme(state.settings.theme, matchMedia('(prefers-color-scheme: dark)').matches));
    updateSettings({ theme: dark ? 'light' : 'dark' });
  });
  document.documentElement.dataset.ready = '1'; // (boot.js speaks up if this never happens)
  await show();
  if (words) toast(words);
  // What nobody waits for comes after the first screen: library sync with the reader's account, if they
  // signed in (readers §7; new things from other devices show on the Library at once, and on other screens
  // the next time they open), and looking for new chapters while the app stays open.
  import('./views-account.js').then((m) => m.startAccount(), () => {});
  library().then((m) => m.startAlertChecks(), () => {});
}

start();
