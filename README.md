# Serial Reader

The first reader app for the **Open Serial** standard: follow web novels from any author's own site, read them, and keep your Library yourself. No account, no lock-in.

It is a plain web app (HTML, CSS and JavaScript, no packages) built to **prove the standard works in a real app** before the standard is marked 1.0 final. It follows the "basic reader app" rules (readers §1) and the app-maker guide steps 1–6, plus the reader side of permanence (checking files are genuine, saving and sharing copies).

> **Try it live:** https://yashjadeja7.github.io/open-serial-reader/ (opens with example novels published by the author app).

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

174 automated tests, no packages needed:

| File | What it checks |
|---|---|
| `tests/text-view.test.js` | Every case in the shared text vectors (`tests/vectors/serial-markdown.json`), twice: through the reference parser and through the app's own screen code. Plus safety: no scripts, outside pictures or event handlers ever get through. |
| `tests/library.test.js` | Follow, unfollow, reading position, "read" marks (`read_through`), New chapters, Unlocked, export, import (merge, never replace), and the export passing the spec's Library schema. |
| `tests/open-link.test.js` | Opening every kind of link: web page with the discovery tag, novel file, author profile, share link, Follow link, personal link, reading list, and every error. |
| `tests/novel.test.js` | Unknown values, chapter list (archives, volumes, labels, private copy overlay), moves, verified authors, translations, unlock options and prices. |
| `tests/permanence.test.js` | Hashes, signatures and key pinning, the `signature` hint, "no going back in time", polite checking (15 minutes, Retry-After, back-off, 30 days), ZIP bundles, permanent copies (including copies that can't be checked, and checking offline with the author file inside the copy). |
| `tests/novel-cache.test.js` | A novel the reader opens again is fetched fresh after a minute (the 15-minute rule is only for automatic checks). |

## A five-minute tour (for testers)

1. Open the app. The empty Library shows **Stories to try**. Tap *The Salt Lantern*.
2. Press **Follow**, then **Start reading**. Chapter 1 has a picture. Scroll halfway, go back to **Library**: *Continue reading* remembers your place.
3. Open chapter 4: it's locked and lists all eight ways to get it.
4. Go to **Open a link**, open *For testers: sample links*, and tap **An unlock link**. Chapter 4 now opens, and appears under **Unlocked** in your Library.
5. In **Settings**, press **Save my Library**, then **Add a saved Library** with that file: nothing is lost or doubled.
6. In a chapter, press **▶ Read aloud**, and try **Aa** for text size and light or dark.
7. On *The Salt Lantern* page, open **Read offline or share** and **Save a copy**. Then open http://localhost:8080/dev-sites/down/saltlantern.example to pretend the author's site is down, and reload the novel: it still works from the saved copy, and **Get a backup copy** fetches a checked copy from another site. Bring it back with `/dev-sites/up/saltlantern.example`.
8. Unusual and hostile novels: open the *edge-case list* link on the Open screen and paste any of its links.

## Test novels

The dev server pretends to be several author websites (see `dev-sites.json`). The app asks for `https://saltlantern.example/novel.json`; the server answers from a local folder.

| Address | What it is |
|---|---|
| `saltlantern.example`, `tamsinvale.example` | The spec repo's example novel and author (signed, locked chapter, private copy, archive, glossary, notice) |
| `austen.example` | *Pride and Prejudice*: 61 chapters, so older ones live in two archive files |
| `carroll.example` | *Alice's Adventures in Wonderland*: pictures with descriptions, poems |
| `wells.example` | *The War of the Worlds* (two volumes) and *The Time Machine*: one author, two novels |
| `shelley.example` | *Frankenstein*: letters labelled "Letter 1–4" before the chapters |
| `doyle.example` | *The Adventures of Sherlock Holmes*: a finished `book` |
| `library.example` | The "Stories to try" reading list |
| `mirror.example` | An exact copy of The Salt Lantern, for the "author's site is down" test |
| `edge.example` | Broken, hostile and unusual files (see `test-sites/edge.example/index.html`) |

The classics are in the public domain. They were converted with `node tools/make-classics.mjs <folder>` from public-domain chapter files. `node test-sites/edge.example/make.mjs` rebuilds the edge cases.

## How it's built

```
app/                 the app (served at /)
  index.html, styles.css
  js/lib/            the spec repo's reference code, unchanged except module lines
  js/net.js          fetching files (and mapping test hosts)
  js/open-link.js    step 1: open any link
  js/novel.js        steps 2–3: novel details, unknown values, chapter list, moves
  js/library.js      the Library: follows, places, read marks, sections, export/import
  js/service.js      loading novels and chapters with offline copies and checks
  js/permanence.js   hashes, signatures, key pinning
  js/copies.js       permanent copies (bundles, mirrors)
  js/zip.js          reading and writing ZIP files
  js/checker.js      polite update checks
  js/text-view.js    safe chapter text: builds the page from the parsed text, never inserts HTML
  js/speech.js       read-aloud with the device's voices
  js/views-*.js      the screens
server/dev-server.js tiny local server for the app and the test hosts
test-sites/          test novels
tests/               automated tests
docs/                edge-case checklist and what building this taught us
```

Safety, in short: chapter text is never inserted as HTML; pictures must be on the chapter's own host and are shown with `<img>`; the page has a strict content security policy; personal links are never shown or shared; share links always use the public page.

## Docs

- [docs/edge-case-checklist.md](docs/edge-case-checklist.md): every "Spec only" edge case that applies to a reader app, and whether this app covers it.
- [docs/building-notes.md](docs/building-notes.md): what building this app taught us, including problems and suggestions for the standard.

## License

The app's code is under the **Apache License 2.0**, the same as the code in the Open Serial spec repo (the reference code in `app/js/lib/` comes from there). The classic novels in `test-sites/` are in the public domain. The Salt Lantern and Tamsin Vale examples come from the spec repo and keep the terms stated in their own files.

## Not done yet

Buying and unlocking (the connect flow), accounts and Library sync, comments and reviews, music for moods, real network peer-to-peer (the app can save and open copies as files, but can't download magnet or similar links), confirming moves by signing key, and re-finding a novel through its author profile when the old host disappears. See the checklist for details.
