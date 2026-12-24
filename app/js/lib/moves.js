// Ported from the Open Serial spec repo: tools/lib/moves.js (reference code).
// Only the module lines changed (require/module.exports -> export), so it runs in browsers and Node.
// May an app follow a novel to its new address without asking the reader? (spec/1-core.md 13.2)
//
// Whoever breaks into the old host controls everything it says: `moved_to`, `moved_from`, redirects,
// and even which author profile the old file names. So the proof has to come from somewhere else.
// Inside one site there is nothing to prove: whoever moves a folder there already runs the place.
const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };
// What one author controls: a host, or on a shared host one @ folder (core 13.1.6).
const homeOf = (u) => {
  try {
    const { origin, pathname } = new URL(u);
    const m = /^\/(?:@|%40)([^/]+)(?:\/|$)/i.exec(pathname);
    return m ? `${origin}/@${m[1].toLowerCase()}/` : `${origin}/`;
  } catch { return null; }
};
const MAX_MOVES = 5;

// from: the address the reader follows. to: where the novel says it went.
// seal: 'pinned' if the file at the new address is signed by a key the app had already pinned for this novel.
// profile: the author's profile, fetched from the address the app knew BEFORE the move was announced.
function moveConfirmed({ from, to, seal, profile }) {
  if (homeOf(from) && homeOf(from) === homeOf(to)) return { confirmed: true, by: 'same-site' };
  if (seal === 'pinned') return { confirmed: true, by: 'seal' };
  if (profile && originOf(profile.self) && originOf(profile.self) !== originOf(from) && (profile.novels || []).includes(to)) return { confirmed: true, by: 'profile' };
  return { confirmed: false };
}

// Follow `moved_to` and redirects from one address. next(address) answers the address it points to, or null.
// Stops at a loop or after 5 moves (13.2.3) and answers null: show the last good copy instead.
function finalAddress(start, next) {
  const seen = new Set([start]);
  let at = start;
  for (let i = 0; i <= MAX_MOVES; i++) {
    const to = next(at);
    if (!to) return at;
    if (seen.has(to)) return null;
    seen.add(to);
    at = to;
  }
  return null;
}

export { moveConfirmed, finalAddress, homeOf, MAX_MOVES };
