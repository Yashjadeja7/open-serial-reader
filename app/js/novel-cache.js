// When can the app reuse a novel it already downloaded in this tab, instead of asking the host again?
//
// Two different rules apply (core 12.3.1):
//   - automatic background checks (the Library): at most once every 15 minutes per novel (checker.js)
//   - the reader opening a novel or a chapter themselves: reuse the copy only for a short while, so a
//     new chapter or an edit shows up when they come back. Asking again is cheap, because the browser
//     sends "has this changed?" and an unchanged file costs almost nothing.

export const REUSE_FOR = 60 * 1000; // one minute: enough for moving between chapters without re-asking

// Does a loaded novel hold what a screen needs: its older chapters, or one chapter and the one before it?
export function hasEnough(have, { withArchives = false, need = null } = {}) {
  if (have.archivesLoaded) return true;
  if (withArchives) return false;
  return !need || have.entries.chapters.findIndex((e) => e.id === need) > 0 || have.entries.notices.some((e) => e.id === need);
}

// have: a loaded novel (with loadedAt) or undefined.
export function canReuse(have, { withArchives = false, need = null, fresh = false, now = Date.now(), maxAge = REUSE_FOR } = {}) {
  if (!have || fresh) return false;
  if (!hasEnough(have, { withArchives, need })) return false;
  return typeof have.loadedAt === 'number' && now - have.loadedAt < maxAge;
}
