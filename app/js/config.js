// Settings from whoever hosts this copy of the app, read at start from config.json next to index.html.
// Hosting anywhere = upload the app/ folder (and, if you like, a config.json). Missing keys use these
// defaults, so a copy with no config.json at all works: the live demo stories and catalog, and the
// writing desk for "Write your own story". A key set to null (or []) in config.json turns it off.
// tools/write-config.mjs writes config.json from environment variables on hosts with a build step.
//
//   featured    a reading list shown as "Stories to try"
//   catalogs    catalog links added the first time Discover opens (…/catalog.json#key=… pins the key)
//   clubs       the club service: where codes are looked up and new clubs are started
//   directories directory addresses whose online search and lists are shown too
//   accounts    the account service offered under "Make a free account" (one address). Without it the app
//               says that everything stays on this device, and offers the backup file instead
//   providers   other reader-account services whose reviews are shown (accounts' are too)
//   authorApp   the writing desk ("Write your own story", and previews it sends are opened without asking)
//   authorApps  other writing desks whose previews are opened without asking
//   contact     where readers can write to whoever runs this copy: mailto:… or https://… (on the Help page)

export const DEFAULT_CONFIG = {
  featured: 'https://yashjadeja7.github.io/open-serial/demo/featured.json',
  catalogs: ['https://yashjadeja7.github.io/open-serial/demo/catalog.json#key=icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8', 'https://serialclubs.vercel.app/c/100000/catalog.json'],
  clubs: 'https://serialclubs.vercel.app/',
  directories: [],
  accounts: null, // set it for sign-in: ACCOUNTS_URL=https://accounts.example
  providers: [],
  authorApp: 'https://writing-desk-iota.vercel.app/',
  authorApps: ['https://yashjadeja7.github.io/open-serial-author/'],
  contact: null,
};

// The account service and the other ones as one list, each once (their reviews are shown).
export function withAccounts({ accounts, providers }) {
  const list = Array.isArray(providers) ? providers.filter((p) => typeof p === 'string') : [];
  // Not said: the first service listed is the one to sign in to, as in older config files.
  const main = typeof accounts === 'string' && accounts ? accounts : accounts === undefined ? list[0] || null : null;
  const same = (a) => (main ? a.replace(/\/+$/, '') === main.replace(/\/+$/, '') : false);
  return { accounts: main, providers: main && !list.some(same) ? [main, ...list] : list };
}

// config.json's contents (anything) -> the settings the app uses.
export function withDefaults(fetched) {
  const own = fetched && typeof fetched === 'object' && !Array.isArray(fetched) ? fetched : {};
  const all = { ...DEFAULT_CONFIG, ...own };
  return { ...all, ...withAccounts({ accounts: 'accounts' in own || !('providers' in own) ? all.accounts : undefined, providers: all.providers }) };
}

// The last config.json seen, so that starting the app doesn't wait for the network. {} = this host has none.
const KEY = 'osr.config';
export function lastConfig(storage = globalThis.localStorage) {
  try {
    return JSON.parse(storage.getItem(KEY));
  } catch {
    return null;
  }
}
export function rememberConfig(config, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(config || {}));
  } catch {
    /* storage blocked: asked again next time */
  }
  return config;
}
