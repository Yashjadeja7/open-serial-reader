// Starting the app and switching screens.

import { state, applySettings, currentRoute, updateSettings } from './app.js';
import { loadTestHosts } from './net.js';
import { prepareFiles, loadSettings } from './store.js';
import { startPwa, sharedLink, install, canInstall, onInstallChange } from './pwa.js';
import { renderLibrary, renderOpen, renderList, startAlertChecks } from './views-library.js';
import { renderHome } from './views-home.js';
import { renderLines } from './views-lines.js';
import { drawWelcome } from './views-welcome.js';
import { renderYou, renderSettings } from './views-you.js';
import { renderNovel, renderAuthor } from './views-novel.js';
import { renderReader, leaveReader } from './views-reader.js';
import { renderMarks, renderShelf } from './views-marks.js';
import { closeSheet } from './sheet.js';
import { shownTheme, isDarkTheme } from './reading-settings.js';
import { renderDiscover } from './views-discover.js';
import { renderClubs, renderClub, renderJoin } from './views-clubs.js';
import { renderPreview } from './views-preview.js';
import { renderConnected, takeReturn } from './views-connect.js';
import { renderSignedIn, startAccount } from './views-account.js';
import { withDefaults } from './config.js';
import { writingDesk } from './preview.js';
import { showKeptPictures } from './pictures.js';
import { drawStreakChip } from './views-stats.js';

const root = document.getElementById('main');

const ROUTES = {
  home: renderHome,
  lines: renderLines,
  you: renderYou,
  clubs: renderClubs,
  club: renderClub,
  join: renderJoin,
  sources: renderClubs, // the address older versions used
  library: renderLibrary,
  open: renderOpen,
  settings: renderSettings,
  novel: renderNovel,
  author: renderAuthor,
  read: renderReader,
  list: renderList,
  marks: renderMarks,
  discover: renderDiscover,
  shelf: renderShelf,
  preview: renderPreview,
  connected: renderConnected,
  'signed-in': renderSignedIn,
  stats: renderYou, // the address older versions used
};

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
    return drawWelcome();
  }
  drawStreakChip(document.getElementById('streak'));
  for (const a of document.querySelectorAll('.app-nav a')) a.setAttribute('aria-current', a.dataset.route === TAB[route] ? 'page' : 'false');
  const render = ROUTES[route] || renderHome;
  // Every screen draws into an element of its own: a slow one that finishes after the reader has moved
  // on draws into thin air, not over the next screen.
  const screen = document.createElement('div');
  screen.className = 'screen';
  root.replaceChildren(screen);
  try {
    await render(screen, params);
  } catch (e) {
    console.error(e);
    screen.replaceChildren(Object.assign(document.createElement('p'), { className: 'problem', textContent: 'Something went wrong showing this screen.' }));
  }
  if (!screen.isConnected) return;
  if (route !== 'read') window.scrollTo(0, 0);
  root.focus({ preventScroll: true });
}

async function start() {
  // Back from the author's site after buying, restoring or signing in (connect flow): the one-time
  // code leaves the address bar at once. Otherwise a link shared into the app from another app
  // (share_target) opens like a pasted link.
  const returned = takeReturn(location.search);
  const shared = returned ? null : sharedLink(location.search);
  if (location.search) history.replaceState(null, '', location.pathname + (returned || (shared ? `#/open?link=${encodeURIComponent(shared)}` : location.hash)));
  const installButton = document.getElementById('install-app');
  installButton.addEventListener('click', () => install());
  onInstallChange(() => (installButton.hidden = !canInstall()));
  startPwa();
  showKeptPictures(document);
  applySettings();
  prepareFiles(); // opens saved copies (and moves any an older version kept in localStorage)
  // Settings from whoever hosts this copy of the app: config.json next to index.html, else the defaults (config.js).
  state.config = withDefaults(await fetch('config.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const desk = writingDesk(state.config);
  for (const el of document.querySelectorAll('[data-desk]')) desk ? (el.href = desk) : el.closest('section').remove();
  state.testHosts = await loadTestHosts();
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
  // Library sync with the reader's account, if they signed in (readers §7). New things from other
  // devices show on the Library at once; other screens pick them up next time they open.
  startAccount();
  startAlertChecks();
  window.addEventListener('osr-synced', () => {
    if (['home', 'library', 'list'].includes(currentRoute().route)) show();
  });
  // One tap to switch between light and dark (Settings also offers "same as my device").
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const dark = isDarkTheme(shownTheme(state.settings.theme, matchMedia('(prefers-color-scheme: dark)').matches));
    updateSettings({ theme: dark ? 'light' : 'dark' });
  });
  show();
}

start();
