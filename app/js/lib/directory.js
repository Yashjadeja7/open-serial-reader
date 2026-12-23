// Ported from the Open Serial spec repo: tools/lib/directory.js (reference code).
// Changed here: the module lines (require/module.exports -> export), so it runs in browsers and Node; and
// `score`, which also finds a tag by its beginning and a word by its singular ("vampire" = "vampires").
// A reference directory (spec/8-discovery.md): turn novel files into search summaries, and search them.
//
//   const index = new Index();
//   index.add(summarize(novelFile, { archives, stats, signed }));
//   index.search({ q: 'lantern', tags: ['fantasy'], language: 'en', max_rating: 'teen', sort: 'popular' })
//     -> a "search-results" document (schema/search-results.schema.json)
//
// No dependencies. Good for small and medium directories, and as an exact description of the search rules.

const RATING_ORDER = ['all', 'teen', 'mature', 'adult'];
const SORTS = new Set(['relevance', 'new', 'updated', 'popular', 'rating', 'chapters']);

// Lower case, no accents, so "Café" matches "cafe". Letters of every script are kept.
const fold = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const words = (s) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// Scripts written without spaces (Chinese, Japanese, Thai…) are matched as substrings instead of words.
const noSpaces = (s) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(s);

// A search summary of one novel, from its own files (main file plus any archives that were loaded).
function summarize(novel, { archives = [], stats = null, signed = false } = {}) {
  const entries = [...novel.entries, ...archives.flatMap((a) => a.entries || [])];
  const stories = entries.filter((e) => e.type !== 'notice');
  const dates = entries.map((e) => Date.parse(e.published)).filter((t) => !Number.isNaN(t));
  const item = {
    novel: novel.self,
    title: novel.title,
    authors: (novel.authors || []).filter((a) => !a.role || a.role === 'author').map((a) => a.name),
    chapters: novel.total_chapters ?? stories.length,
    words: stories.reduce((sum, e) => sum + (e.word_count || 0), 0),
    free_chapters: stories.filter((e) => e.access === 'free').length,
    has_early_access: stories.some((e) => e.access === 'locked'),
    signed: Boolean(signed),
  };
  for (const k of ['summary', 'language', 'tags', 'status', 'rating', 'warnings']) if (novel[k] !== undefined) item[k] = novel[k];
  if (novel.id) item.id = novel.id;
  if (novel.cover) { try { item.cover = new URL(novel.cover, novel.self).href; } catch { /* skip */ } }
  if (dates.length) { item.started = new Date(Math.min(...dates)).toISOString(); item.updated = new Date(Math.max(...dates)).toISOString(); }
  if (stats) {
    if (stats.followers !== undefined) item.followers = stats.followers;
    if (stats.ratings) { item.stars = stats.ratings.average; item.ratings = stats.ratings.count; }
  }
  return item;
}

class Index {
  constructor() { this.items = []; }

  add(item) {
    // One entry per novel. The same address again brings a newer summary. The same id at another address
    // proves nothing by itself (8-discovery 10.3.1): the first one stays, unless only the new one is signed.
    const twin = this.items.find((x) => x.novel === item.novel) || (item.id && this.items.find((x) => x.id === item.id));
    if (twin && twin.novel !== item.novel && !(item.signed && !twin.signed)) return this;
    if (twin) this.items = this.items.filter((x) => x !== twin);
    this.items.push({ ...item, _text: { title: fold(item.title), authors: fold((item.authors || []).join(' ')), summary: fold(item.summary), tags: (item.tags || []).map(fold) } });
    return this;
  }

  // How well an item matches the words of a query. 0 = no match. Title counts most, then author, tags, summary.
  static score(item, q) {
    if (!q) return 1;
    const t = item._text;
    if (noSpaces(q)) {
      const f = fold(q);
      return (t.title.includes(f) ? 5 : 0) + (t.authors.includes(f) ? 3 : 0) + (t.summary.includes(f) ? 1 : 0);
    }
    const qs = words(q);
    if (!qs.length) return 1;
    let total = 0;
    for (const w of qs) {
      const one = w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w;
      const inWords = (text) => words(text).some((x) => x === w) ? 2 : words(text).some((x) => x.startsWith(one)) ? 1 : 0;
      const s = inWords(t.title) * 5 + inWords(t.authors) * 3 + Math.max(0, ...t.tags.map(inWords)) * 3 + inWords(t.summary);
      if (!s) return 0; // every word must match somewhere
      total += s;
    }
    if (t.title === fold(q)) total += 20; // exact title
    return total;
  }

  search(params = {}) {
    const q = String(params.q || '').trim();
    const sort = SORTS.has(params.sort) ? params.sort : q ? 'relevance' : 'updated';
    const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 100);
    const offset = Math.max(Number(params.after) || 0, 0);
    const tags = (params.tags || []).map(fold);
    const maxRating = RATING_ORDER.indexOf(params.max_rating || 'teen');
    const avoid = new Set((params.without_warnings || []).map(fold));

    let hits = this.items
      .filter((x) => !params.language || (x.language || '').toLowerCase().split('-')[0] === params.language.toLowerCase().split('-')[0])
      .filter((x) => !params.status || x.status === params.status)
      // Unrated and unknown ratings count as adult (spec README, unknown values), so they're hidden unless asked for.
      .filter((x) => { const r = RATING_ORDER.indexOf(x.rating); return (r === -1 ? 3 : r) <= (maxRating === -1 ? 1 : maxRating); })
      .filter((x) => tags.every((t) => (x._text.tags || []).includes(t)))
      .filter((x) => !(x.warnings || []).some((w) => avoid.has(fold(w))))
      .filter((x) => !params.min_chapters || (x.chapters || 0) >= Number(params.min_chapters))
      .filter((x) => !params.updated_after || Date.parse(x.updated || 0) >= Date.parse(params.updated_after))
      .filter((x) => !params.started_after || Date.parse(x.started || 0) >= Date.parse(params.started_after))
      .filter((x) => !params.free_to_start || (x.free_chapters || 0) > 0)
      .map((x) => ({ x, score: Index.score(x, q) }))
      .filter((h) => h.score > 0);

    const by = {
      relevance: (a, b) => b.score - a.score || (b.x.followers || 0) - (a.x.followers || 0),
      new: (a, b) => Date.parse(b.x.started || 0) - Date.parse(a.x.started || 0),
      updated: (a, b) => Date.parse(b.x.updated || 0) - Date.parse(a.x.updated || 0),
      popular: (a, b) => (b.x.followers || 0) - (a.x.followers || 0) || b.score - a.score,
      rating: (a, b) => ((b.x.ratings || 0) >= 5 ? b.x.stars || 0 : 0) - ((a.x.ratings || 0) >= 5 ? a.x.stars || 0 : 0) || (b.x.ratings || 0) - (a.x.ratings || 0),
      chapters: (a, b) => (b.x.chapters || 0) - (a.x.chapters || 0),
    };
    hits.sort((a, b) => by[sort](a, b) || (a.x.title < b.x.title ? -1 : 1));

    const page = hits.slice(offset, offset + limit).map(({ x, score }) => {
      const { _text, ...item } = x;
      return sort === 'relevance' ? { ...item, score } : item;
    });
    const query = { ...params, sort };
    const out = { spec: '1.0', kind: 'search-results', query, total: hits.length, items: page };
    if (offset + limit < hits.length) out.next = String(offset + limit);
    return out;
  }
}

// ---------- catalogs (spec/8-discovery.md §2) ----------

// A catalog file from an index: every item's summary, for readers' apps to search on the device.
function toCatalog(index, { self, name, description, maintainer, policy, languages, updated = new Date().toISOString() }) {
  const items = index.items.map(({ _text, ...item }) => item).sort((a, b) => (a.title < b.title ? -1 : 1));
  const out = { spec: '1.0', kind: 'catalog', self, name, updated, total: items.length, items };
  if (description) out.description = description;
  if (maintainer) out.maintainer = maintainer;
  if (policy) out.policy = policy;
  if (languages) out.languages = languages;
  return out;
}

// Build a searchable index from a catalog (and any of its parts already downloaded).
Index.fromCatalog = (catalog, parts = []) => {
  const idx = new Index();
  for (const item of [...(catalog.items || []), ...parts.flatMap((p) => p.items || [])]) idx.add(item);
  return idx;
};

// Like an app-store repository link: the catalog address plus the maintainer's key fingerprint,
// so adding a catalog from a link pins its key straight away (permanence 4.2).
const catalogLink = (address, publicKey) => `${address}#key=${encodeURIComponent(publicKey)}`;
function parseCatalogLink(link) {
  const u = new URL(link);
  const key = new URLSearchParams(u.hash.replace(/^#/, '')).get('key') || null;
  u.hash = '';
  return { address: u.href, key };
}

// Standard named lists every directory and app can offer the same way (spec/8-discovery.md §3.3).
// Returns search parameters for a list name, or null if the name isn't a standard one.
function listParams(name, { now = new Date().toISOString() } = {}) {
  const genre = /^genre\/([a-z0-9-]{1,50})$/.exec(name);
  if (genre) return { tags: [genre[1]], sort: 'popular' };
  const ninety = new Date(Date.parse(now) - 90 * 86400000).toISOString();
  return {
    new: { sort: 'new' },
    updated: { sort: 'updated' },
    popular: { sort: 'popular' },
    rising: { sort: 'popular', started_after: ninety },
    completed: { status: 'completed', sort: 'popular' },
    free: { free_to_start: true, sort: 'popular' },
  }[name] || null;
}

export { summarize, Index, fold, RATING_ORDER, toCatalog, catalogLink, parseCatalogLink, listParams };
