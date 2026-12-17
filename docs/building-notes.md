# What building this reader taught us

Notes from building the first Open Serial reader app, from the app maker's point of view. The first part is tips for anyone building a reader. The second part is problems and suggestions for the standard itself; each one names the rule it's about.

## Tips for app makers

1. **Reuse the reference code.** `serial-markdown.js`, `offers.js`, `share.js` and `library-merge.js` from the spec repo ran in the browser with only their module lines changed. Then run the shared text vectors against *your own screen code*, not just the parser: we built a tiny fake document so the exact code that draws chapters is tested against every vector.
2. **Never insert chapter text as HTML.** Build elements from the parsed tree. A strict content security policy on the page is a cheap second safety net.
3. **Keep two addresses apart:** the real public address (used for the Library, share links, same-host checks) and the address your app actually downloads from (test hosts, mirrors, offline copies). Mixing them up breaks the self rule and the picture checks.
4. **Keep byte-order marks when hashing.** Browsers drop a leading byte-order mark when decoding text by default; keep it (`ignoreBOM: true`) or hashes of such files won't match.
5. **Browsers only speak after a real tap,** and some throw away speech pieces you don't keep a reference to, so they never report "finished". Keep references, and retry once when speech is cut off.
6. **"New chapters" needs memory of every id ever seen,** not just the last list, because entries move into archives that you don't always download.
7. **Think about the novel page as the full chapter list.** Readers expect it to start at chapter 1, which for a long novel lives in an archive.
8. **Plain words matter.** Readers never see "signature", "bundle", "personal link" or "mirror" in this app: they see "Genuine: really from the author", "Save a copy", "unlock link" and "a backup copy".
9. **Keep chapter copies in IndexedDB, not localStorage.** localStorage holds about 5 MB, which is a few long novels. IndexedDB holds hundreds of megabytes. Keep a small description of each copy (size, which novel, which chapter) apart from its text, so a "storage used" screen never has to read every chapter. Reads must see a copy the moment it's saved, before the database has finished writing it.

10. **Make one folder that runs anywhere.** Put the host's choices (which catalogs, which writing desk) in a settings file the app reads at start, with defaults in the code, so the same folder works with or without a build step. Keep one list of security headers and write each host's own file from it; a test that compares them stops them drifting apart. Hash-based screens (`#/novel?...`) mean no host needs rewrite rules.
11. **A preview handoff needs `window.opener`.** The writing desk opens the reader in a new window and passes the novel file with `postMessage`. Accept only messages from the window that opened you, answer only to the origin that sent them, and never send `Cross-Origin-Opener-Policy: same-origin` from either app: it silently cuts the link.

## Problems and suggestions for the standard

Ordered roughly by how much they affect apps.

### 1. Web apps can't read `Retry-After` (core 13.1.1, 12.3.2)
Browsers only let a page read a few response headers from another site. `Retry-After` and `ETag` aren't among them unless the host sends `Access-Control-Expose-Headers`. So a web-based reader can't obey `Retry-After` from a normal static host.
**Suggest:** 13.1.1 adds "and `Access-Control-Expose-Headers: ETag, Last-Modified, Retry-After`".

### 2. Sending `If-None-Match` from a web app triggers an extra request (core 12.3.1)
A browser treats `If-None-Match` set by the page as a non-simple header and first sends an `OPTIONS` request, which many static hosts reject. The browser's own cache does the same job safely (it revalidates with ETag / Last-Modified when asked to).
**Suggest:** a note in 12.3.1: "Web apps can meet this by letting the browser cache revalidate (for example `cache: 'no-cache'`) instead of setting these headers themselves."

### 3. `total_entries` counts notices, so apps can't show "N chapters" (core 5.1–5.3)
To show a chapter count without downloading every archive, we add the main file's chapters to the archives' `count`, but both include notices.
**Suggest:** an optional `total_chapters` (chapters and extras only), or say archives never hold notices.

### 4. Starting at chapter 1 needs the archives (core 5.5)
"Start reading" needs chapter 1's id, which for long novels sits in the oldest archive. And 5.5 says to load archives "only when a reader opens the full chapter list or an old chapter".
**Suggest:** say plainly that the novel page counts as the full chapter list; optionally let `archives[]` carry the first entry's id.

### 5. No way to know a novel is signed without asking for `.sig` (permanence §4)
Apps must request `novel.json.sig` for every novel on every check, which is a 404 for every unsigned novel.
**Suggest:** an optional hint in the novel file, such as `"signature": "novel.json.sig"`. It proves nothing by itself; it only says where to look.

### 6. Reading position has no chapter number (readers 3.4, core 3.2.4)
Rule 3.2.4 says that if the reader's place was in a deleted entry, move them to the next entry *by number*. But `progress` only holds the entry id, so once the entry is gone an app that only has the Library file can't know its number.
**Suggest:** allow an optional `number` in `progress`.

### 7. What is "new" right after an import? (readers 3.2, core 3.2.4)
"New" means ids the app hadn't seen at its last check. After importing a Library from another app there is no last check, so either everything is new or nothing is.
**Suggest:** say what apps should do: we treat entries published after the follow's `followed` time as new, which felt right.

### 8. Unsigned permanent copies can't be opened by someone new (permanence 5.2.1)
A friend sends an unsigned bundle; the receiver has never seen the novel, so there's no trusted novel file to check hashes against. By the rule it can't be opened at all.
**Suggest:** decide whether apps MAY open such a copy with a clear "We couldn't check this copy" warning, or whether authors should be pushed to sign.

### 9. First-time trust for copies needs the internet (permanence 4.2)
The first time an app sees a novel through a bundle, it needs the author's profile to check the signature. Offline, the copy can't be checked.
**Suggest:** let a bundle carry the author's `author.json` (and its `.sig`) so first-time checks can work offline, with the usual pinning rules.

### 10. Pictures in copies aren't covered (permanence 4.7)
Covers, pictures and audio aren't covered by the signature, so an offline copy's pictures can't be checked.
**Suggest:** optional hashes for pictures (for example `content_hash`-style entries for files referenced by chapters), or say clearly that apps show them as "unchecked".

### 11. Bundles assume the novel file is called `novel.json` (permanence 5.3)
5.3 says the bundle includes `novel.json`. If a novel's file has another name, it's unclear what the bundle holds.
**Suggest:** "the novel file is always stored as `novel.json` at the top of the bundle, whatever its name on the host".

### 12. Real peer-to-peer is hard for web apps (permanence 5.1.4, 5.4)
Magnet and similar links need extra libraries and outside networks that a plain web app can't use. Sharing a bundle *as a file* (USB stick, nearby sharing, a message) works today and is checked the same way.
**Suggest:** mention file sharing of bundles as the simplest peer-to-peer, and that `p2p` links are mainly for native apps.

### 13. Share links for novels without a web page (readers 10.1.3)
A share link is the novel's `page`, or the novel file if there is no page. Someone without a reader app who opens a novel file sees raw data, which contradicts 10.1.3.
**Suggest:** `page` SHOULD be present when a novel is shared publicly.

### 14. "Free every 23 hours" can't be shown per reader (monetization §3)
The public file can say a wait offer exists, but not when *this* reader can next use it. Apps can only show the offer's text.
**Suggest:** later, a host endpoint or a field in the private copy (for example `reader.wait_until`).

### 15. The discovery type is still a placeholder (README decision 1)
Everything works with `application/vnd.openserial+json`, but every app and author page will hard-code it. The name should be settled before 1.0 final.

### 16. "Preview before publishing" isn't described (readers, author tools)
This reader and the Open Serial author app agree on a small message exchange (`open-serial/preview-ready`, `-bundle`, `-opened`, `-failed`, version 1; see `app/js/preview.js`) so an author can see an unpublished novel in a reader app. Other reader and author apps would have to copy it from the code.
**Suggest:** describe it next to bundles (permanence §5), as optional, with the safety rules: only the opening window, answer only its origin, the same checks as any copy, and never added to the Library on its own.

## What the standard adopted

After the end-to-end tests between the reader and author apps, the spec took up most of the suggestions above (all additions, nothing breaks): `total_chapters` (3), the `signature` hint (5), `progress.number` (6), the rule for "new" after an import (7), opening unchecked copies with a warning (8), the author profile inside bundles (9), the bundle's novel file always named `novel.json` (11), CORS expose headers (1), and the "automatic vs deliberate check" rule that came from a real bug in this app (a reopened novel showed a stale copy). This app now follows all of them.
