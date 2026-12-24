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
8. **Plain words matter.** Readers never see "signature", "bundle", "personal link" or "mirror" in this app: they see "Same seal as last time", "Keep a copy", "unlock link" and "a backup copy". And don't promise more than a check proves: our first version said "Genuine: really from the author", but a seal only shows it's the same person as before.
9. **Keep chapter copies in IndexedDB, not localStorage.** localStorage holds about 5 MB, which is a few long novels. IndexedDB holds hundreds of megabytes. Keep a small description of each copy (size, which novel, which chapter) apart from its text, so a "storage used" screen never has to read every chapter. Reads must see a copy the moment it's saved, before the database has finished writing it.

10. **Make one folder that runs anywhere.** Put the host's choices (which catalogs, which writing desk) in a settings file the app reads at start, with defaults in the code, so the same folder works with or without a build step. Keep one list of security headers and write each host's own file from it; a test that compares them stops them drifting apart. Hash-based screens (`#/novel?...`) mean no host needs rewrite rules.
11. **A preview handoff needs `window.opener`.** The writing desk opens the reader in a new window and passes the novel file with `postMessage`. Accept only messages from the window that opened you, answer only to the origin that sent them, and never send `Cross-Origin-Opener-Policy: same-origin` from either app: it silently cuts the link.
12. **One client info file serves every sign-in.** Buying on an author's site and signing in to a reader account both identify the app by `openserial-client.json` next to `index.html`, and both come back to the app's own address with `?code&state`. Tell them apart by which trip the `state` belongs to (each kept in the tab that started it), clear the code from the address bar before anything else runs, and swap it at once. A copy that can't be sent back to (no address set) can still buy: the author's site shows the unlock link to paste.
13. **Send token requests as forms.** OAuth token endpoints expect `application/x-www-form-urlencoded`; a JSON body works with some servers and fails with others.
14. **Check an id_token's signature with WebCrypto, but take the algorithm from the key.** ES256 and RS256 work in every browser; Ed25519 only in newer ones, so treat "this browser can't use that key" as "not checked" rather than "wrong", and still check `iss`, `aud`, `exp` and `nonce` (readers 6.1.1 allows this, since the token came straight from the provider).
15. **Don't keep a second copy of the Library just to know whether to upload.** A short fingerprint of the last copy both sides agreed on (ignoring `exported` and `app`) is enough to skip unchanged uploads and to answer a `304` without fetching.
16. **Refresh tokens rotate, so refresh in one tab.** The Web Locks API makes the other tabs wait and then read the new tokens from storage; save the new refresh token before using the new access token.
17. **A sync that runs while the reader keeps reading** can come back to a Library that changed meanwhile. Merge the result with the current Library (the same reference merge) instead of replacing it, and sync again soon.
18. **When the account's permission for unlock links changes, the app can't just stop sending them.** A provider treats an app *with* the permission that leaves a link out as removing it. To stop sharing links, sign in again without the permission (7.3.1 then protects the stored links).
19. **Reuse the EPUB builder.** The spec's `tools/lib/epub.js` runs in the browser unchanged except for its module lines. Feed it only chapters the reader can open, only pictures from the chapter's own site, and the public page as the book's link: an e-book is easy to pass around, so it must never carry a personal link.
20. **Removed chapters a reader owns** (monetization 6.9) share a number with whatever replaced them. Keep them out of the story list used for counts, "new" and next/previous, and put them back where the reader browses (the chapter list) and in their own e-book, ordered by number then date. The EPUB builder has no field for a line under a chapter heading, so the e-book puts "Removed by the author…" as the chapter's first paragraph; a `note` field per chapter in `tools/lib/epub.js` would be cleaner.
21. **Read aloud a sentence at a time.** One utterance per paragraph can't show where it is, and long utterances get cut off in some browsers. Speak sentence-sized pieces, mark the one being spoken with the CSS Custom Highlight API (`CSS.highlights`, no change to the page's elements), and restart the current sentence on resume, because `pause()`/`resume()` are unreliable across browsers. Media Session buttons only show while the page plays real audio in some browsers, so keep the controls on screen too.
22. **"Read past the end" needs a big top margin.** An IntersectionObserver on the last paragraph misses a reader who jumps past it in one go; give it `rootMargin: '100000px 0px 0px 0px'` so anything above the screen counts as seen.
23. **Count reading time only while someone reads:** the page visible, recent activity (or speech or auto-scroll running), and gaps of at most a minute. Add words read as the reading position grows, rounding the running total rather than each step, or the counts drift.
24. **Keep what the standard doesn't cover in `extensions`.** Reading time goes in the Library file under an `extensions` key named after a page that describes it ([reading-stats.md](reading-stats.md)), so other apps keep or ignore it. The Library schema doesn't list `extensions` yet, and the reference merge drops unknown top-level fields, so the app reads its part straight from an imported file before merging, and reading time stays on the device rather than going through account sync.
25. **New-chapter alerts in the background:** Periodic Background Sync (installed Chrome and Edge only) runs in the service worker, which can't read localStorage. Give it a small watch list in Cache Storage (which novels, the address to check, every chapter id already seen), written by the page after each check. Ask for notification permission only from a tap in Settings, and keep checking while the app is open where the background check isn't available. For testing, headless Chromium's default shell reports notification permission as `denied`; use the full browser (`channel: 'chromium'`) and `ServiceWorker.dispatchPeriodicSyncEvent` over the DevTools protocol.
26. **Search what's on the device, and use the reader's paragraph numbers.** "Find in this novel" reads the saved chapter copies, so it works offline and asks nothing of the author's host. Number paragraphs the same way the page does (every block but scene breaks) so a result opens at the right place; a test checks it against the page builder. Fold case and accents character by character, keeping where each character came from, so the match shows in the original words.
27. **Translation on the device:** the Translator API may need to download a language first, which needs a tap. So translate automatically only when `availability()` says `available`, show the button only when some pair works, and keep the original elements to put back (highlights, names and positions all refer to the author's words, so don't allow new highlights on a translation).
28. **Quote pictures on a canvas** need no fonts from outside: read the page's own font stacks from its CSS variables. Make the picture before the tap (keep the PNG ready), because sharing files must happen straight from the tap. `navigator.canShare({ files })` says whether the share menu takes pictures; otherwise download it. Count the 300-character limit for locked chapters in characters, not UTF-16 units.
29. **Say where things are saved, everywhere it matters.** "Saved on this phone only" next to the place where something was just saved (a followed story, a finished chapter) did more for understanding than any settings screen. Offer the account there, once, and never block reading with it.
30. **A changed file isn't an error page.** When a novel no longer fits its seal, keep showing the last copy that did and don't overwrite it. Check first, save after.
31. **"The same host" needs one function.** On a service that many authors share, the host is the author's `@` folder. Every place that compared origins (unlock links, review replies, comments, sign-in tokens) had to use the same rule, and browsers and servers disagree about `//@name/` and `%2F`, so be the stricter of the two.
32. **Merge before every upload.** "Nothing changed at the server" isn't enough to replace its copy: another version of the app may have left out what it didn't understand. Fetch, merge, check that no unlock link would go missing, then save.
33. **A report needs an answer, not a thank-you.** Say who has it, what they can do and what they can't. The site that hosts the page is nearly always someone else.
34. **Test first lines in other scripts.** Our rule for skipping headings ("no small letters") threw away every story in Hindi, Japanese and Arabic, which have none.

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

### 17. The reference provider's forms failed in real browsers (fixed)
`Referrer-Policy: no-referrer` on every page makes browsers send `Origin: null` with form posts, and the provider refused those as cross-site, so sign-up and sign-in broke in Chromium while interop (with a pretend browser) passed. Fixed in the spec repo (pages now send `same-origin`). Lesson for anyone running end-to-end tests: drive at least one real browser through every form.

### 18. Reviews don't say which ones are "mine" (community 3.2.5)
`reviewer.id` is a stable public id, and with the reference provider it equals the id_token's `sub`, so an app can find the reader's own review. The spec doesn't promise that they match.
**Suggest:** say that `reviewer.id` equals the `sub` the provider gives apps, or give apps a "my reviews" address; a `409` with `existing` already helps when posting twice.

### 19. Comments need the host's address in the author app
The author app only writes `comments` (and `connect`) into a novel when the author set the host's address, so a novel uploaded to a plain web host never has comments even if the author later moves to a host that supports them. Apps can't do anything about it; the author app could explain it next to the setting.

### 20. The Library schema doesn't list `extensions` (readers, README V5)
The README allows an `extensions` object anywhere, but `library.schema.json` doesn't mention it and the reference `mergeLibraries` keeps only the fields it knows, so extension data is lost in a merge unless each app puts it back.
**Suggest:** list `extensions` in the Library schema and keep it in the reference merge (newest wins per key).

### 21. Quote pictures and the share link (readers 10.2)
10.2 covers quotes shared as text with their share link. A picture can't carry a clickable link, so this app prints the link on the picture and also sends it with the share. Worth a line in the spec: "a quote shared as a picture SHOULD show the share link on it."

## What the standard adopted

After the end-to-end tests between the reader and author apps, the spec took up most of the suggestions above (all additions, nothing breaks): `total_chapters` (3), the `signature` hint (5), `progress.number` (6), the rule for "new" after an import (7), opening unchecked copies with a warning (8), the author profile inside bundles (9), the bundle's novel file always named `novel.json` (11), CORS expose headers (1), and the "automatic vs deliberate check" rule that came from a real bug in this app (a reopened novel showed a stale copy). This app now follows all of them.
