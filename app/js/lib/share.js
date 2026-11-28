// Ported from the Open Serial spec repo: tools/lib/share.js (reference code).
// Only the module lines changed (require/module.exports -> export), so it runs in browsers and Node.
// Share links and Follow links (spec/3-readers.md, "Sharing").

// A share link points at the novel's public web page (or public file), plus an optional chapter and paragraph:
//   https://saltlantern.example/#entry=second-path&paragraph=12
// It never contains a private address, so sharing can't leak a reader's paid access.
function shareLink(novel, { entry, paragraph } = {}) {
  const base = novel.page || (novel.private ? novel.public : novel.self);
  if (!base) throw new Error('Novel has no public address to share');
  const url = new URL(base);
  const parts = [];
  if (entry) parts.push('entry=' + encodeURIComponent(entry));
  if (entry && paragraph) parts.push('paragraph=' + Number(paragraph));
  url.hash = parts.join('&');
  return url.href;
}

// Read a share link back: { address, entry, paragraph }. Unknown fragments are ignored.
function parseShareLink(link) {
  const url = new URL(link);
  const params = new URLSearchParams(url.hash.replace(/^#/, ''));
  url.hash = '';
  const entry = params.get('entry') || undefined;
  const p = Number(params.get('paragraph'));
  return { address: url.href, entry, paragraph: entry && Number.isInteger(p) && p > 0 ? p : undefined };
}

// A Follow link an author can put on their own page. Reader apps register as handlers for it.
const FOLLOW_SCHEME = 'web+openserial:';
const followLink = (address) => FOLLOW_SCHEME + address;
function parseFollowLink(link) {
  if (!link.startsWith(FOLLOW_SCHEME)) return null;
  const rest = decodeURIComponent(link.slice(FOLLOW_SCHEME.length));
  try {
    const u = new URL(rest);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

// Quotes from locked chapters are kept short, to protect the author's paid work.
const LOCKED_QUOTE_LIMIT = 300;
function quoteAllowed(text, entry) {
  return entry.access !== 'locked' || [...text].length <= LOCKED_QUOTE_LIMIT;
}

export { shareLink, parseShareLink, followLink, parseFollowLink, quoteAllowed, LOCKED_QUOTE_LIMIT };
