# Edge-case checklist (reader app)

Every row marked **"Spec only"** in the spec's `spec/edge-cases.md` that applies to a reader app, and how this app handles it.

**Covered** = built and checked by an automated test or by hand in the browser (marked which). **Partly** = some of it. **Not yet** = planned for later. **Not for a basic reader** = belongs to a feature this app doesn't have yet (accounts, buying, comments).

## Covered

| Case | What should happen | How this app does it | Checked by |
|---|---|---|---|
| Chapter deleted while being read (core 3.2.4) | Reader moves to the next chapter | Remembers each chapter's number; if the saved chapter is gone, says so and opens the next one | test `novel.test.js` (next by number); not tried in the browser |
| Unknown rating / access / offer type (README table) | Adult / locked / not shown | Unknown rating hidden behind "For adults only"; unknown access shown locked with no way to unlock; unknown offers never described | tests + browser (`edge.example/hostile`, `unknown-rating`) |
| Thousands of readers checking (core 12.3) | 15-minute minimum, caching, back-off | Library checks at most every 15 minutes per novel; the browser revalidates with ETag / Last-Modified; 429/503 wait for Retry-After; failures double the wait up to a day | tests `permanence.test.js` (checking) |
| GIF paused for reduced motion (text 5.5) | Paused | With "reduce motion" on, GIFs show a "Show moving picture" button instead of playing | test `text-view.test.js`; no real GIF tried |
| Fan translation (core 7.1.3) | Shown as unofficial | A translation whose original doesn't list it is labelled "fan translation" | test `novel.test.js`; no example data to try in the browser |
| Right-to-left novel (readers 4.4) | Laid out right to left | `dir="rtl"` from `direction` or the language | tests + browser (`edge.example/rtl`) |
| Unconfirmed move (core 13.2.1) | Reader is asked | Reads from the new place; a banner asks "Follow it there?" | tests + browser (`edge.example/moved-old`) |
| Move loop or more than 5 moves (core 13.2.3) | Stop | Stops, shows the last working address, never offers the broken move | tests + browser (`edge.example/loop-a`) |
| Copied file claiming another novel's `self` (core 2.2.1) | Fetched address used | The address fetched is always the key, never `self` | tests + browser (`edge.example/copied`) |
| Host down, rate limits (core 12.3) | Back off; 30 days, then copies | Back-off as above; after 30 days of 404s the novel shows "Not available"; the saved copy keeps working, and "Get a backup copy" checks a mirror | tests + browser (dev server "down" switch) |
| Novel taken down (core 13.3) | Not shown; owned chapters stay | `gone: true` or 410 shows "no longer available" and stops checks; chapters saved on the device stay readable | tests + browser (`edge.example/gone`) |
| Mirror serves an older signed version (permanence 4.4) | Rejected | Copies older than the newest version seen are refused | test `permanence.test.js` |
| No account (readers 1.8) | Everything works locally | The whole app runs without an account; the Library lives on the device | browser |
| Novel without comments (community 2.2) | App must not add its own | This app has no comments of its own | by design |
| Reader deliberately reopens a novel after the author published (core 12.3.1) | Fresh copy shown | A copy from this tab is reused for at most a minute; opening a link always fetches again; the Library keeps the 15-minute rule | test `novel-cache.test.js` + browser (found by the end-to-end tests) |
| Copy that can't be checked (permanence 5.2.1a) | Opened only with a warning, never as genuine | Asks first ("We couldn't check this copy. It may have been changed."), then keeps that warning on the novel and its chapters until the author's own site answers; never replaces a version the device already has; never moves "newest seen" forward | tests + browser (unsigned classic, site down) |
| Bundle checked offline the first time (permanence 5.3.1a) | Works if it carries `author/author.json` | Uses the bundled profile when the author's site can't be reached; pinned keys still win; saved copies include `author/` | tests `permanence.test.js` |
| Chapter deleted while being read, with the number stored (readers 3.4) | Reader moves to the next chapter | The reading position stores the chapter `number`; it passes the spec's Library schema | tests `library.test.js` |
| Verified shown as "real name" (identity 2.3) | Not allowed | "✓ verified" explains: the same person runs this novel and this author page; it doesn't tell you who they are in real life | browser |
| Author edits the chapter after a highlight (readers 11.1) | Found again, or marked "changed" | Found with the spec's `findQuote` over the reference plain text; if the words are gone, the mark stays, shows ⚠ at its paragraph and says "the passage changed" | tests `marks.test.js` + browser |
| Highlights, bookmarks, notes and shelves across devices (readers 11.4, §12) | Merged by id, later edit wins, removals spread | Removing keeps a `deleted` record; export/import merges with the spec's `mergeLibraries`; the export passes the Library schema | tests `marks.test.js` + browser (save, wipe, add back) |
| Tapping a name the reader hasn't reached yet (readers 13.1) | Never revealed | Only terms whose `first_appears` is this chapter or earlier are underlined or tappable | tests `marks.test.js` + browser |

## Partly

| Case | What's done | What's missing |
|---|---|---|
| Move confirmed by pinned key or author profile (core 13.2.1) | Confirmed by the author profile (on another host): the follow switches and keeps progress (tests) | Confirming a move with a pinned signing key |
| Redirect from the old address (core 13.2.2) | Treated like `moved_to`: read from the new place, follow switches only when confirmed | No automated test with a real redirect (the dev server doesn't redirect) |
| Leaked personal link (monetization 9.1) | 401/403/410 shows "Your unlock link stopped working" with a Restore button | Restore needs the connect flow, which isn't built yet (button disabled) |
| Price change, edit, refund, subscription end, host shutdown (monetization §8) | Whatever the private copy lists is what the reader can open; chapters already opened stay readable offline | Removing borrowed chapters from the offline copy when the private copy drops them |
| Planned key change (permanence 4.3) | The logic exists (`keysFromSignedProfile` in `permanence.js`) | Not wired into the app or tested |

## Not yet

| Case | Why |
|---|---|
| Old host refuses or disappears: re-find through the author profile (core 13.4) | Needs matching by `id` and pinned key across the profile's novels; planned |

## Not for a basic reader

| Case | Belongs to |
|---|---|
| Mark as unread doesn't sync (readers §8) | No "mark unread" button yet; no sync |
| Sync conflict `412` (readers §7) | Accounts and sync |
| App without the private scope (readers 7.3) | Accounts and sync |
| Stolen unlock code; unlisted return address (monetization 7.1) | Connect flow |
| Website tricking a signed-in reader into "restore" (monetization 7.1) | Connect flow |
| Two anonymous purchases on two devices (monetization 7.4) | Author's host |
| Gift link used twice (monetization 7.7) | Author's host |
| Paragraph comment after a revision; spoilers (community 2.4, 2.5) | Comments |
| Provider token sent to an author host (readers 6.4–6.5) | Accounts |
| Fake reviews (community 3.3) | Reviews |
