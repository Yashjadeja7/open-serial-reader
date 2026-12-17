# Serial Reader

The first reader app for the **Open Serial** standard: follow web novels from any author's own site, read them, and keep your Library yourself. No account, no lock-in.

It is a plain web app (HTML, CSS and JavaScript, no packages) built to **prove the standard works in a real app** before the standard is marked 1.0 final. It follows the "basic reader app" rules (readers §1) and the app-maker guide steps 1–6, plus the reader side of permanence (checking files are genuine, saving and sharing copies).

> **Try it live:** https://yashjadeja7.github.io/open-serial-reader/ (opens with example novels published by the author app).

## What it does

- **Follow novels from any author's site** and see them together in a Library: Continue reading, New chapters, Unlocked.
- **Reads offline.** Chapters you open are kept on the device; **Save for offline** keeps a whole novel. Storage is shown per novel in Settings, with **Free up space**.
- **Installs like an app** (its own icon and window), starts without internet, and offers **Reload** when a new version is ready. Links shared from other apps open in it.
- **Your way of reading:** five themes (device, light, sepia, dark, true black), four device fonts including an easy-to-read one, text size, line spacing, width, indented or spaced paragraphs, justified text, and **scroll or turn pages** (tap the sides, swipe, or use the mouse wheel; "3 of 12" at the bottom). Changes show live while you read.
- **Highlights, notes, bookmarks and shelves**, saved in your Library file so they move with you.
- **Read aloud** with the device's voices; recorded readings and voice notes when the author provides them.
- **Discover** stories in signed catalogs, searched on the device.
- **Private by design:** no account, no analytics; nothing leaves the device except requests to authors' own sites.

## Why this exists

This project is my way of giving back to the web novel community.

Web novels are where I had my greatest adventures, where I found my calling, and the medium that has brought me the most joy. I want their future to be open and solid: a thriving ecosystem, not something locked inside a few apps until it fades away.

The goal is simple:
- **Anyone can create** and find readers easily.
- **Creators earn fairly**, in the best way possible, without predatory contracts.
- **The stories outlast us.** The adventures we all love should never disappear because a platform shut down.

It all comes from a place of love, and nothing else.

## The Open Serial family

| Project | What it is |
|---|---|
| [**Website**](https://yashjadeja7.github.io/open-serial/) | Start here: the idea, live demo novels, and where everything is |
| [**open-serial**](https://github.com/Yashjadeja7/open-serial) | The standard itself: spec, schemas, validator, reference code, examples, end-to-end tests |
| [**open-serial-reader**](https://github.com/Yashjadeja7/open-serial-reader) *(this repo)* | A reader web app: [try it live](https://yashjadeja7.github.io/open-serial-reader/) |
| [**open-serial-author**](https://github.com/Yashjadeja7/open-serial-author) | An author app ("writing desk") that publishes novels as files you own |

## Run it

You need [Node.js](https://nodejs.org/) 20 or newer. The Open Serial spec repo should sit next to this folder (as `../Web novel`), because two of the test novels come from its `examples/` folder.

```
npm start
```

Then open **http://localhost:8080/**. (Different port: `PORT=8090 npm start`. Spec repo somewhere else: `SPEC_REPO=/path/to/spec npm start`.)

## Test it

```
npm test
```

After changing anything in `app/`, run `node tools/stamp-sw.mjs`: it updates the list of files the installed app keeps for offline use, and its version, so installed copies offer "Reload" for the new version. (A test reminds you if you forget.)

249 automated tests, no packages needed:

| File | What it checks |
|---|---|
| `tests/text-view.test.js` | Every case in the shared text vectors (`tests/vectors/serial-markdown.json`), twice: through the reference parser and through the app's own screen code. Plus safety: no scripts, outside pictures or event handlers ever get through. |
| `tests/library.test.js` | Follow, unfollow, reading position, "read" marks (`read_through`), New chapters, Unlocked, export, import (merge, never replace), and the export passing the spec's Library schema. |
| `tests/open-link.test.js` | Opening every kind of link: web page with the discovery tag, novel file, author profile, share link, Follow link, personal link, reading list, and every error. |
| `tests/novel.test.js` | Unknown values, chapter list (archives, volumes, labels, private copy overlay), moves, verified authors, translations, unlock options and prices. |
| `tests/permanence.test.js` | Hashes, signatures and key pinning, the `signature` hint, "no going back in time", polite checking (15 minutes, Retry-After, back-off, 30 days), ZIP bundles, permanent copies (including copies that can't be checked, and checking offline with the author file inside the copy). |
| `tests/marks.test.js` | Bookmarks, highlights and notes (finding a passage again after an edit with the spec's `findQuote`, "the passage changed"), shelves and sharing a shelf as a reading list, export/import and merging of both (checked against the spec's schemas), the chapter text map matching the reference plain text for every vector, spoiler-safe glossary names, "Previously…" recaps, and licences in plain words. |
| `tests/discovery.test.js` | Catalogs added by link: key pinned from the link, signature checked against the maintainer, changed, re-keyed, unsigned-when-promised and older catalogs refused, parts checked by hash; searching on the device with no network at all; filters, sorts and the standard lists; directories; reviews, chapter reviews and author replies (only from the novel's own host). |
| `tests/storage.test.js` | Offline copies on the device: read straight after saving, the one-time move out of localStorage, making room when the device is full, memory when there's no database, sizes per novel, what "Free up space" removes and keeps, saving a whole novel for offline. |
| `tests/pwa.test.js` | Installing and starting offline: the service worker's file list and version match the app, every module is saved, the manifest (icons, shortcuts, share target), no inline scripts or styles; in a sandbox, the service worker answers the app's own files from its save, never touches authors' files, takes over only after "Reload", and puts the network first on localhost; links shared in from other apps. |
| `tests/reading-settings.test.js` | How chapters look: defaults, five themes (each with a matching bar colour in the stylesheet), device fonts only, limits and steps for size and spacing, settings from older versions made valid, CSS variables and page attributes, "Reset to defaults". |
| `tests/novel-cache.test.js` | A novel the reader opens again is fetched fresh after a minute (the 15-minute rule is only for automatic checks). |

## A five-minute tour (for testers)

1. Open the app. In Chrome or Edge, **Install app** appears in the top bar (on iPhone: Share → Add to Home Screen). Once installed or visited, the app opens without internet. The empty Library shows **Stories to try**. Tap *The Salt Lantern*.
2. Press **Follow**, then **Start reading**. Chapter 1 has a picture. Scroll halfway, go back to **Library**: *Continue reading* remembers your place.
3. Open chapter 4: it's locked and lists all eight ways to get it.
4. Go to **Open a link**, open *For testers: sample links*, and tap **An unlock link**. Chapter 4 now opens, and appears under **Unlocked** in your Library.
5. In **Settings**, press **Save my Library**, then **Add a saved Library** with that file: nothing is lost or doubled.
6. In a chapter, press **▶ Read aloud**, and try **Aa**: change the colours, font, size and spacing and watch the chapter change behind the panel; choose **Turn pages** and tap the right side of the screen. Select some words to highlight them (pick a colour, add a note), press **🔖 Bookmark**, and tap an underlined name to see who it is. Your marks are listed under **My highlights and notes** in the Library.
7. On a novel page, use **Add to a shelf**; open the shelf from the Library and try **Share this shelf**. Open *Alice* chapter 5 after a long break to see **Previously…**.
8. On *Pride and Prejudice*, press **Save for offline**: all 61 chapters are saved on the device. **Settings → Storage on this device** shows the space used per novel, with **Free up space** (finished chapters and novels you don't follow) and **Remove**.
9. On *The Salt Lantern* page, open **Read offline or share** and **Save a copy**. Then open http://localhost:8080/dev-sites/down/saltlantern.example to pretend the author's site is down, and reload the novel: it still works from the saved copy, and **Get a backup copy** fetches a checked copy from another site. Bring it back with `/dev-sites/up/saltlantern.example`.
10. Unusual and hostile novels: open the *edge-case list* link on the Open screen and paste any of its links.

## Test novels

The dev server pretends to be several author websites (see `dev-sites.json`). The app asks for `https://saltlantern.example/novel.json`; the server answers from a local folder.

| Address | What it is |
|---|---|
| `library.example` | The "Stories to try" reading list and a signed test catalog (`node tools/make-catalog.mjs` rebuilds it) |
| `accounts.readers.example` | A pretend reader-account service with example reviews |
| `yashjadeja7.github.io` | The live demo novels and demo catalog, served from the spec repo's `site/` folder |
| `saltlantern.example`, `tamsinvale.example` | The spec repo's example novel and author (signed, locked chapter, private copy, archive, glossary, notice) |
| `austen.example` | *Pride and Prejudice*: 61 chapters, so older ones live in two archive files |
| `carroll.example` | *Alice's Adventures in Wonderland*: pictures with descriptions, poems |
| `wells.example` | *The War of the Worlds* (two volumes) and *The Time Machine*: one author, two novels |
| `shelley.example` | *Frankenstein*: letters labelled "Letter 1–4" before the chapters |
| `doyle.example` | *The Adventures of Sherlock Holmes*: a finished `book` |
| `mirror.example` | An exact copy of The Salt Lantern, for the "author's site is down" test |
| `edge.example` | Broken, hostile and unusual files (see `test-sites/edge.example/index.html`) |

The classics are in the public domain. They were converted with `node tools/make-classics.mjs <folder>` from public-domain chapter files. `node test-sites/edge.example/make.mjs` rebuilds the edge cases.

## How it's built

```
app/                 the app (served at /)
  index.html, styles.css, manifest.webmanifest, icon.svg, icons/
  sw.js              service worker: the app's own files for offline start; never authors' files
  js/pwa.js          installing ("Install app"), "A new version is ready: Reload", links shared in from other apps
  js/lib/            the spec repo's reference code, unchanged except module lines
  js/net.js          fetching files (and mapping test hosts)
  js/open-link.js    step 1: open any link
  js/novel.js        steps 2–3: novel details, unknown values, chapter list, moves
  js/library.js      the Library: follows, places, read marks, sections, export/import
  js/service.js      loading novels and chapters with offline copies and checks
  js/store.js        the Library and settings (localStorage); offline copies through file-store.js
  js/file-store.js   offline copies in IndexedDB (memory if unavailable), moved once from older localStorage copies
  js/offline.js      saving a whole novel for offline, and what "Free up space" removes
  js/views-storage.js  "Save for offline" on novel pages and the storage card in Settings
  js/permanence.js   hashes, signatures, key pinning
  js/copies.js       permanent copies (bundles, mirrors)
  js/zip.js          reading and writing ZIP files
  js/checker.js      polite update checks
  js/text-view.js    safe chapter text: builds the page from the parsed text, never inserts HTML
  js/speech.js       read-aloud with the device's voices
  js/reading-settings.js  themes, fonts, sizes, spacing, scroll or pages: rules and CSS variables
  js/views-display.js     the "Aa" controls (reading sheet and Settings)
  js/pager.js        turning pages: the chapter in screen-wide columns, taps, swipes, wheel
  js/sheet.js        the bottom sheet used for Aa, notes and highlights
  js/marks.js        bookmarks, highlights, notes and shelves (readers §11–12)
  js/text-map.js     links the chapter on screen to its plain text, so highlights can be saved and found again
  js/novel-cache.js  how long a downloaded novel is reused when the reader opens it again
  js/views-*.js      the screens
server/dev-server.js tiny local server for the app and the test hosts
test-sites/          test novels
tests/               automated tests
docs/                edge-case checklist and what building this taught us
```

Safety, in short: chapter text is never inserted as HTML; pictures must be on the chapter's own host and are shown with `<img>`; the page has a strict content security policy; personal links are never shown or shared; share links always use the public page.

## Discover and settings file

The **Discover** tab searches the catalogs you add (signed lists of stories, spec section 8) on your device, so it's private and works offline. It shows the standard lists (New, Recently updated, Popular, Rising, Completed, Free to start), genre chips, and a search box with filters and sorts.

The app reads an optional `config.json` next to `index.html`:

| Key | Meaning |
|---|---|
| `featured` | A reading list shown as "Stories to try" |
| `catalogs` | Catalog links added the first time Discover opens (`…/catalog.json#key=…` pins the maintainer's key) |
| `directories` | Directory info addresses whose online search and lists are shown too |
| `providers` | Reader-account services whose reviews are shown |

The live site's `config.json` is written by `.github/workflows/pages.yml`; locally, `dev-sites.json` supplies one.

## Docs

- [docs/edge-case-checklist.md](docs/edge-case-checklist.md): every "Spec only" edge case that applies to a reader app, and whether this app covers it.
- [docs/building-notes.md](docs/building-notes.md): what building this app taught us, including problems and suggestions for the standard.

## Design

One stylesheet (`app/styles.css`), no outside fonts or scripts. Its colours are CSS variables shared with the Open Serial author app and website, in light, sepia, dark and true black (or "same as my device"). The interface uses the device's own font; chapters use the reader's choice of device font (a book serif by default) in a comfortable reading column (narrow, medium about 38rem, or wide).

| Width | Layout |
|---|---|
| Phone (under 640px) | Bottom navigation; full-width reading; 44px touch targets |
| Tablet | Wider cards and grids; chapters and highlights open as side drawers while reading |
| Desktop (1280px and up) | Several columns of covers; cover beside the novel details; while reading, a centred column with the chapter list on the left and your highlights and notes on the right |

The reading view hides its slim top and bottom bars while you scroll down (tap the text or scroll up to bring them back). It shows a progress line and "minutes left", restores your place to the exact paragraph, and keeps space for pictures while they load so the text doesn't jump.

## License

The app's code is under the **Apache License 2.0**, the same as the code in the Open Serial spec repo (the reference code in `app/js/lib/` comes from there). The classic novels in `test-sites/` are in the public domain. The Salt Lantern and Tamsin Vale examples come from the spec repo and keep the terms stated in their own files.

## Not done yet

Buying and unlocking (the connect flow), accounts and Library sync, comments and reviews, music for moods, real network peer-to-peer (the app can save and open copies as files, but can't download magnet or similar links), confirming moves by signing key, and re-finding a novel through its author profile when the old host disappears. See the checklist for details.
