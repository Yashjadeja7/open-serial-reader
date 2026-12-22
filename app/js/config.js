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
//   providers   reader-account services whose reviews are shown
//   authorApp   the writing desk ("Write your own story", and previews it sends are opened without asking)
//   authorApps  other writing desks whose previews are opened without asking

export const DEFAULT_CONFIG = {
  featured: 'https://yashjadeja7.github.io/open-serial/demo/featured.json',
  catalogs: ['https://yashjadeja7.github.io/open-serial/demo/catalog.json#key=icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8', 'https://serialclubs.vercel.app/c/100000/catalog.json'],
  clubs: 'https://serialclubs.vercel.app/',
  directories: [],
  providers: [],
  authorApp: 'https://writing-desk-iota.vercel.app/',
  authorApps: ['https://yashjadeja7.github.io/open-serial-author/'],
};

// config.json's contents (anything) -> the settings the app uses.
export function withDefaults(fetched) {
  const own = fetched && typeof fetched === 'object' && !Array.isArray(fetched) ? fetched : {};
  return { ...DEFAULT_CONFIG, ...own };
}
