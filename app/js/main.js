// Starting the app and switching screens.

import { state, applySettings, currentRoute, updateSettings } from './app.js';
import { loadTestHosts } from './net.js';
import { prepareFiles, loadSettings } from './store.js';
import { startPwa, sharedLink, install, canInstall, onInstallChange } from './pwa.js';
import { renderLibrary, renderOpen, renderSettings, renderList, startAlertChecks } from './views-library.js';
import { renderNovel, renderAuthor } from './views-novel.js';
import { renderReader, leaveReader } from './views-reader.js';
import { renderMarks, renderShelf } from './views-marks.js';
import { closeSheet } from './sheet.js';
import { shownTheme, isDarkTheme } from './reading-settings.js';
import { renderDiscover } from './views-discover.js';
import { renderPreview } from './views-preview.js';
import { renderConnected, takeReturn } from './views-connect.js';
import { renderSignedIn, startAccount } from './views-account.js';
import { withDefaults } from './config.js';
import { showKeptPictures } from './pictures.js';
import { renderStats } from './views-stats.js';

const root = document.getElementById('main');

const ROUTES = {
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
  stats: renderStats,
};

async function show() {
  const { route, params } = currentRoute();
  leaveReader();
  closeSheet();
  for (const a of document.querySelectorAll('.app-nav a')) a.setAttribute('aria-current', a.dataset.route === route ? 'page' : 'false');
  const render = ROUTES[route] || renderLibrary;
  try {
    await render(root, params);
  } catch (e) {
    console.error(e);
    root.replaceChildren(Object.assign(document.createElement('p'), { className: 'problem', textContent: 'Something went wrong showing this screen.' }));
  }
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
    if (['library', 'list'].includes(currentRoute().route)) show();
  });
  // One tap to switch between light and dark (Settings also offers "same as my device").
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const dark = isDarkTheme(shownTheme(state.settings.theme, matchMedia('(prefers-color-scheme: dark)').matches));
    updateSettings({ theme: dark ? 'light' : 'dark' });
  });
  show();
}

start();
