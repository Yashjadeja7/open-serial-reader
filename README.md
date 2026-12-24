# Serial Reader

The first reader app for the **Open Serial** standard: follow web novels from any author's own site and read them in one place. No account needed. With a free one, your stories and places are on every device.

It is a plain web app (HTML, CSS and JavaScript, no packages) built to **prove the standard works in a real app** before the standard is marked 1.0 final. It follows the "basic reader app" rules (readers §1) and the app-maker guide steps 1–6, plus the reader side of permanence (checking seals, saving and sharing copies).

> **Try it live:** https://serial-reader-woad.vercel.app/ (opens with example novels published by the author app).

## The screens

| Screen | What it's for |
|---|---|
| Front page | What the app is, shown with stories from the catalogs. Seen once; `#/about` opens it again |
| **Home** | Carry on where you stopped, new chapters, then rows of stories by mood and genre |
| **First lines** | One opening at a time with nothing to say whose it is. Swipe past it, or turn it over to meet the story |
| **Discover** | Search, genres, filters, and the standard lists |
| **Library** | Your stories, shelves, and what's new |
| **You** | Time read, streak, goal, highlights, and settings |
| Reading | Only the words. Tap for the bars; everything else is behind **Aa** and **More** |

Every row, cover and line on them is read from the catalogs, the authors' files or your own Library when the screen opens. There is no list of novels in the code, and a section with nothing to show isn't drawn.

## What it does

- **Follow novels from any author's site** and see them together in a Library: Continue reading, New chapters, Unlocked. Search by title, author or tag; sort (recently read or updated, title, most left to read, recently followed); show only novels with new chapters, in progress, not started or finished; covers or a list, with progress bars and a count of new chapters on each. Your choices are remembered.
- **Reads offline.** Chapters you open are kept on the device; **Save for offline** keeps a whole novel. Storage is shown per novel in Settings, with **Free up space**.
- **Find in this novel:** search every chapter saved on the device for a name, a place or a line you remember (no internet needed); a result opens the chapter at that paragraph with the words marked.
- **Translate on your device:** where the browser has a built-in translator, a chapter can be shown in your language, translated on the device (nothing is sent anywhere) and clearly labelled as a machine translation, with the author's own words one tap away. It can carry on for every chapter of that novel. Hidden in browsers that can't do it.
- **Download as e-book:** the chapters you can read (free ones and ones you unlocked) as one EPUB file for Kobo, Apple Books, Kindle and other e-readers, with the cover, pictures, volumes and the author's notes, and any chapter you bought that the author later removed (labelled, in its usual place). Locked chapters you don't have are never in it.
- **New chapter alerts, if you want them:** turn them on in Settings and your device checks the novels you follow (straight with each author's site, about twice a day, even with the app closed where the browser allows it) and shows a notification; the number of new chapters shows on the app icon.
- **Installs like an app** (its own icon and window), starts without internet, and offers **Reload** when a new version is ready. Links shared from other apps open in it.
- **Your way of reading:** five themes (device, light, sepia, dark, true black), four device fonts including an easy-to-read one, text size, line spacing, width, indented or spaced paragraphs, justified text, and **scroll or turn pages** (tap the sides, swipe, or use the mouse wheel; "3 of 12" at the bottom). Changes show live while you read.
- **Hands-free and keyboard reading:** arrow keys and Space turn pages or chapters, letters for bookmark, listen, contents and full screen (`?` lists them); swipe sideways for the next chapter; **Auto** scrolls by itself at a speed you set (a finger on the screen holds it); the screen stays on while you read; full screen where the browser allows.
- **Buy, gift and restore on the author's own site:** every way to unlock a chapter has its own button (buy the chapter, join a membership, wait for it free, the whole book); the reader pays on the author's site and comes straight back to the chapter, unlocked. Give a novel as a gift and send the link; open a gift link to accept one. **Restore access** brings purchases back on a new phone, or when an unlock link stops working. The app never sees a card.
- **Comments, the author's own:** read and join the conversation under each chapter and on the novel page, with counts beside paragraphs (tap one to see what readers said there, or select words and press **Comment**). Replies two levels deep, the author highlighted, supporter labels, spoilers hidden until tapped, likes, reporting, and deleting your own. You write first, then sign in on the author's site and come back to post. Novels without comments never get a comment section.
- **Your reading is saved, and the app always says where:** on this device, or in your account. **Make a free account** and your stories, places, highlights, notes and shelves are on all your devices. Links to chapters you bought only go along if you tick a box. Signed-in readers can **write, change and delete reviews**. Without an account, **Back up** saves one file with everything, clubs and settings included ([docs/backup.md](docs/backup.md)).
- **When the next chapter comes,** in your own time, if the author has said so; also how the story was made and what the author asks of AI, always as the author's own words.
- **Seals, said plainly:** "Sealed by its publisher", "Same seal as last time". A story changed after it was sealed isn't shown, and a new seal is a question for you, not a guess. A seal never claims to show who wrote something.
- **Report this story:** pick what's wrong, and the app says who has the report now, what they can do, and who can take the page itself down.
- **What you buy stays yours:** if an author later removes a chapter you bought, it stays in your list, labelled, and still opens.
- **Up next** at the end of every chapter: the next title and how long it is, one tap to go on (or how to unlock it, if it's locked), and the chapter marked as read.
- **Your reading:** time spent reading or listening, words read and chapters finished each day, a streak, and an optional daily goal shown as a ring under You. It stays on the device (and in your backup file).
- **Highlights, notes, bookmarks and shelves**, saved in your Library file so they move with you.
- **Share a quote as a picture:** select words and press **Share** for a quote card in four looks, with the chapter, the novel, the author and a link back to the paragraph printed on it. Share it through the phone's share menu or save the picture. Drawn on the device; quotes from locked chapters stay under 300 characters.
- **Read aloud** with the device's voices: the sentence being read is marked and kept in view, it goes on into the next chapter by itself (stopping at locked chapters and ones with warnings), with a sleep timer (end of chapter, 15, 30 or 60 minutes), voice and speed while listening, and lock-screen and headphone controls where the browser offers them. Recorded readings and voice notes when the author provides them.
- **Discover** stories in signed catalogs, searched on the device.
- **Connected to the writing desk:** authors press *Preview in Serial Reader* in the [author app](https://github.com/Yashjadeja7/open-serial-author) to see their novel here, as readers will, before uploading anything. Readers who'd like to write find **Write your own story** in the Library and Settings.
- **Host it anywhere:** one plain folder, set up with environment variables or a small settings file: Vercel, Netlify, Cloudflare Pages, GitHub Pages, Docker or any web server (see [Host it anywhere](#host-it-anywhere)).
- **Private by design:** no account needed, no analytics; nothing leaves the device except requests to authors' own sites (and to the account service, if you sign in to one).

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
| [**open-serial-reader**](https://github.com/Yashjadeja7/open-serial-reader) *(this repo)* | A reader web app: [try it live](https://serial-reader-woad.vercel.app/) |
| [**open-serial-author**](https://github.com/Yashjadeja7/open-serial-author) | An author app ("writing desk") that publishes novels as files you own |

## Run it

You need [Node.js](https://nodejs.org/) 20 or newer. The Open Serial spec repo should sit next to this folder (as `../Web novel`), because two of the test novels come from its `examples/` folder.

```
npm start
```

Then open **http://localhost:8080/**. (Different port: `PORT=8090 npm start`. Spec repo somewhere else: `SPEC_REPO=/path/to/spec npm start`.)

## Host it anywhere

The app is the `app/` folder: plain files, no build. Any host that serves files can run it, and every host gets the same settings and the same security headers.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FYashjadeja7%2Fopen-serial-reader&env=AUTHOR_APP_URL&envDescription=The%20address%20of%20your%20writing%20desk%20(the%20author%20app)%2C%20or%20%22none%22.%20Leave%20the%20suggested%20one%20to%20use%20the%20public%20desk.&envDefaults=%7B%22AUTHOR_APP_URL%22%3A%22https%3A%2F%2Fyashjadeja7.github.io%2Fopen-serial-author%2F%22%7D&envLink=https%3A%2F%2Fgithub.com%2FYashjadeja7%2Fopen-serial-reader%23settings)
[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/Yashjadeja7/open-serial-reader)

| Host | How | Settings and headers |
|---|---|---|
| **Vercel** | Import the repo (or press *Deploy*). Nothing to choose: `vercel.json` says "no framework", runs `node tools/write-config.mjs` and serves `app/`. | Environment variables in the project settings; headers from `vercel.json` |
| **Netlify** | Import the repo (or press *Deploy*). `netlify.toml` runs the same step and publishes `app/`. | Environment variables in the site settings; headers from `app/_headers` |
| **Cloudflare Pages** | Connect the repo. Build command `node tools/write-config.mjs`, output folder `app`. | Environment variables in the project settings; headers from `app/_headers` |
| **GitHub Pages** | `.github/workflows/pages.yml` runs the same step and publishes `app/` (this is the live demo). | Environment variables in the workflow. GitHub Pages can't send headers; the page's own security policy still applies |
| **Docker** | `docker build -t serial-reader .` then `docker run -p 8080:8080 -e AUTHOR_APP_URL=https://… serial-reader` | Environment variables at `docker run`; headers from `server/static-server.js` (no packages, no test hosts) |
| **Any web server** | Upload `app/`. Add a `config.json` next to `index.html` if you want other settings. | Send the headers in `hosting/headers.json` if your server lets you |

### Settings

Every setting is optional: with none at all, the app shows the live demo's stories and catalog and links to the public writing desk. On hosts with a build step, set environment variables; `tools/write-config.mjs` turns them into `app/config.json` (and stops the build with a message if an address is mistyped). Anywhere else, write `app/config.json` yourself. The defaults are in `app/js/config.js`.

| Environment variable | `config.json` key | Meaning |
|---|---|---|
| `FEATURED_LIST` | `featured` | A reading list shown as "Stories to try" |
| `CATALOGS` | `catalogs` | Catalog links added the first time Discover opens (`…/catalog.json#key=…` pins the maintainer's key); separate several with commas or spaces |
| `CLUBS_URL` | `clubs` | The club service: where six-digit codes are looked up and new clubs start. `none` hides **Start a club**; links to clubs still work |
| `DIRECTORIES` | `directories` | Directory info addresses whose online search and lists are shown too |
| `ACCOUNTS_URL` | `accounts` | The account service behind **Make a free account** (one address, like `https://accounts.example`). Without it the app says that everything stays on the device, and offers the backup file |
| `PROVIDERS` | `providers` | Other reader-account services whose reviews are shown too |
| `AUTHOR_APP_URL` | `authorApp` | The writing desk: **Write your own story** links to it, and its previews open without asking |
| `AUTHOR_APPS` | `authorApps` | Other writing desks whose previews open without asking |
| `APP_CONTACT` | `contact` | Where readers can write to you: an email address or a page. Shown under **Help** |
| `APP_URL` | (writes `openserial-client.json`) | Where this copy lives, like `https://reader.example/` or `https://you.github.io/open-serial-reader/`. Vercel and Netlify fill it in themselves; set it on other hosts. See below |

Empty means the default; `none` turns a setting off (`null` or `[]` in `config.json`). Addresses must start with `https://` (`http://` only on this computer). Locally, `dev-sites.json` supplies the settings, unless you've written an `app/config.json` (delete it to go back).

**Headers.** `hosting/headers.json` is the one policy: the page's content security policy (plus `frame-ancestors 'none'`), `nosniff`, no referrer, a small permissions policy, and "check for a newer copy every time" for `index.html`, `sw.js`, `config.json` and the manifest. `node tools/hosting-files.mjs` writes it into `vercel.json` and `app/_headers`; the Docker server and the dev server read it directly. A test checks they all match. Screens are `#/` addresses, so no host needs rewrites, and changing `config.json` never upsets installed copies (it's fetched fresh, not saved with the app).

### Buying and signing in on authors' sites

To buy, restore, accept a gift or sign in, readers go to the author's own site and come back with the result (the connect flow, monetization §7). Authors' sites need to know which app is asking and where they may send readers back, so each copy of the app publishes a small file next to `index.html`: `openserial-client.json`, with the app's name and its own address. `tools/write-config.mjs` writes it from `APP_URL` (or the address Vercel or Netlify gives the build; several addresses can be listed, the first is the main one). The local dev server makes one for whatever address you use.

Without that file (an upload to a plain web server with no build step, or a test copy at another address), buying still works: the author's site opens in a new tab and shows the reader's unlock link to copy, which they paste under **Open a link**. To add the file by hand, copy this with your own address:

```json
{ "spec": "1.0", "kind": "client", "client_id": "https://reader.example/openserial-client.json", "name": "Serial Reader", "website": "https://reader.example/", "return_to": ["https://reader.example/"] }
```

How it stays safe: a fresh secret and a random check value for every trip (PKCE S256 and `state`), kept only in that browser tab; the one-time code leaves the address bar at once and is swapped within minutes; the connect page and token address must be on the novel's own site; the reader's existing unlock link is sent only to its own site; sign-in tokens are kept per site and only ever sent back to that site.

What readers buy stays theirs: if the author later deletes a chapter a reader bought, the author's site keeps it in that reader's personal copy marked as removed (monetization 6.9). The app shows it to that reader in its old place, labelled "Removed by the author", still readable and savable for offline, but it no longer counts as part of the story: it's never "new", Next and Previous skip it, and it has no comments or reviews.

### Reader accounts (Library sync and reviews)

**Make a free account** (on **You**, after the first chapter and after following a story) signs the reader up at the service in `ACCOUNTS_URL` (readers §6–7). It can be any service running the Open Serial account rules, such as the spec repo's [reference one](https://github.com/Yashjadeja7/open-serial/tree/main/provider). It is the same account the writing desk uses. **Use another account service** lets a reader type a different address. Signing in uses the same `openserial-client.json` as buying, so it works on any copy with `APP_URL` set; the service needs nothing else from you.

- The app checks the service's two small files, signs in with PKCE, `state` and `nonce`, checks that the answer came from that service, and checks the sign-in's signature with the service's published key where the browser can (ES256, RS256 or EdDSA).
- It syncs when it opens, soon after a chapter is finished, and at most once a minute otherwise: fetch, merge (the spec's reference merge), save only if something changed, stop if an unlock link the account holds would be lost, and fetch-merge-save again if another device saved in between. One tab at a time does it.
- Links to chapters the reader bought are only sent if they tick the box under **Chapters you bought** (off by default, explained in plain words). Without it they never leave the device, and the service keeps any it already has.
- The service's key is only ever sent to that service. Signing out ends the sign-in there too.

To try it on your computer, run the spec repo's provider and tell the dev server about it:

```
OPENSERIAL_ISSUER=http://localhost:7200 OPENSERIAL_DEV_LOCALHOST=1 node "../Web novel/provider/server.mjs"
ACCOUNTS_URL=http://localhost:7200 npm start
```

The dev server lets this copy reach a plain `http://localhost` address (a real copy only reaches `https` ones). `DEV_PROVIDERS` adds more of them.

### Connecting the writing desk

The writing desk's **Preview in Serial Reader** opens this app's `#/preview` screen in a new window and hands it the novel's download copy, with no upload. This app answers only the window that opened it, opens previews straight away from the desk named in `authorApp` (or `authorApps`), and asks first for any other desk. The copy goes through the same checks as any novel file; a banner says it's a preview until the author presses **Stop previewing**, and it joins the Library only if they press Follow. The messages are described at the top of `app/js/preview.js`. Point the desk back at this app with its own `READER_APP_URL` setting.

Everything the two apps share, and what they never do, is written up in the standard's repo: [How the reading app and the writing app work together](https://github.com/Yashjadeja7/open-serial/blob/main/docs/connected-apps.md).

## Test it

```
npm test
```

After changing anything in `app/`, run `node tools/stamp-sw.mjs`: it updates the list of files the installed app keeps for offline use, and its version, so installed copies offer "Reload" for the new version. (A test reminds you if you forget.)

480 automated tests, no packages needed:

| File | What it checks |
|---|---|
| `tests/text-view.test.js` | Every case in the shared text vectors (`tests/vectors/serial-markdown.json`), twice: through the reference parser and through the app's own screen code. Plus safety: no scripts, outside pictures or event handlers ever get through. |
| `tests/library.test.js` | Follow, unfollow, reading position, "read" marks (`read_through`), New chapters, Unlocked, export, import (merge, never replace), and the export passing the spec's Library schema. |
| `tests/open-link.test.js` | Opening every kind of link: web page with the discovery tag, novel file, author profile, share link, Follow link, personal link, reading list, and every error. |
| `tests/novel.test.js` | Unknown values, chapter list (archives, volumes, labels, private copy overlay, bought chapters the author removed), moves, verified authors, translations, unlock options and prices. |
| `tests/permanence.test.js` | Hashes, signatures and key pinning, the `signature` hint, "no going back in time", polite checking (15 minutes, Retry-After, back-off, 30 days), ZIP bundles, permanent copies (including copies that can't be checked, and checking offline with the author file inside the copy). |
| `tests/marks.test.js` | Bookmarks, highlights and notes (finding a passage again after an edit with the spec's `findQuote`, "the passage changed"), shelves and sharing a shelf as a reading list, export/import and merging of both (checked against the spec's schemas), the chapter text map matching the reference plain text for every vector, spoiler-safe glossary names, "Previously…" recaps, and licences in plain words. |
| `tests/discovery.test.js` | Catalogs added by link: key pinned from the link, signature checked against the maintainer, changed, re-keyed, unsigned-when-promised and older catalogs refused, parts checked by hash; searching on the device with no network at all; filters, sorts and the standard lists; directories; reviews, chapter reviews and author replies (only from the novel's own host). |
| `tests/storage.test.js` | Offline copies on the device: read straight after saving, the one-time move out of localStorage, making room when the device is full, memory when there's no database, sizes per novel, what "Free up space" removes and keeps, saving a whole novel for offline. |
| `tests/pwa.test.js` | Installing and starting offline: the service worker's file list and version match the app, every module is saved, the manifest (icons, shortcuts, share target), no inline scripts or styles; in a sandbox, the service worker answers the app's own files from its save, never touches authors' files, takes over only after "Reload", and puts the network first on localhost; links shared in from other apps. |
| `tests/reading-settings.test.js` | How chapters look: defaults, five themes (each with a matching bar colour in the stylesheet), device fonts only, limits and steps for size and spacing, settings from older versions made valid, CSS variables and page attributes, "Reset to defaults". |
| `tests/reader-nav.test.js` | Moving around while reading: every keyboard shortcut (and when they stay out of the way: typing, panels, Ctrl/Alt/Cmd, a focused button), right-to-left arrows, swipes versus scrolling, scrolling by itself (speed limits, whole pixels, page turns when due, pause and go on, stop at the end), keeping the screen on (idle limit, busy, hidden tab, asked again), and the "Up next" card (read on with minutes, unlock first, all caught up). |
| `tests/preview.test.js` | "Preview in Serial Reader": only the window that opened the app counts, previews that can't be used are refused in plain words, the writing desk from the settings opens straight away and any other is asked about, "Write your own story" hidden without a desk, a novel being previewed reads from the device even where an older version is online, and pictures from novel files kept on the device. |
| `tests/hosting.test.js` | Hosting anywhere: settings from environment variables (defaults, lists, "none", typos stop the build), the GitHub Pages workflow reproducing the live demo, one header policy carried by `vercel.json` and `app/_headers` and matching the page's own, Vercel and Netlify set-up, the Docker image using the production server, and that server sending only the app's files with the headers. |
| `tests/connect.test.js` | Buying, gifts, restoring and signing in on authors' sites: this copy's address and client info (any folder, a second address), the connect page only on the novel's own site, gift links, PKCE against the RFC example, every parameter of the trip and the secret kept in the tab, matching the return by `state`, old trips forgotten, the code swap's exact fields, personal links only sent to and accepted from their own site, sign-in tokens per site, plain words for every problem, client info from `APP_URL`/Vercel/Netlify, and the reference host accepting it. |
| `tests/library-tools.test.js` | Finding things in a big Library: what each novel shows (chapters read, new ones but never news, progress), search across title, authors and tags ignoring case and accents, the filters and their counts, and every sort (titles without a leading "The"). |
| `tests/find.test.js` | Find in this novel: paragraph numbers that match the reader's (checked against the real page builder), case and accents that don't matter (also for accents written as two characters), snippets cut at whole words, and results across chapters in reading order with a limit. |
| `tests/translate.test.js` | Translate on your device: which languages are offered (yours first, never the novel's own), hidden without a translator, the novel's language as written or detected on the device, ready versus needs a download, and paragraphs translated with the one on screen first, failures kept as written, and Stop. |
| `tests/clubs.test.js` | Clubs: codes however they are typed, one link for people and apps, a plain catalog joined the same way |
| `tests/quote-card.test.js` | Quote pictures: at most 300 characters from a locked chapter (counted in characters, cut at a word), line breaking (also for writing without spaces), the biggest type that fits, the card's layout with the chapter, novel, author and share link inside the margins, and right-to-left drawing. |
| `tests/alerts.test.js` | New chapter alerts: the watch list (every id the device has seen, where to fetch, nothing announced twice, off unless turned on), and the service worker's part run in a sandbox: what counts as new (not news or drafts), one notification per novel opening the chapter, a whole background check that asks only the listed sites and counts on the icon, nothing without permission, and taps that only ever open the app. |
| `tests/stats.test.js` | Your reading: local calendar days, time and words adding up, each chapter once a day, streaks (today not read yet, gaps, the best), the daily goal and the last 7 days, merging two devices' numbers from a backup, cleaning what comes from storage or a file, counting only active time and words passed the first time, and the stats riding in the backup file as an extension without entering the Library. |
| `tests/listen.test.js` | Read aloud: sentences (not split after Mr. or initials; long ones cut at a comma; Chinese and Japanese stops), the voice chosen for the novel's language, going on into the next chapter only when it can be read, and a pretend speech engine for pause and go on, skipping, a new speed, the sleep timer and a sentence that gets cut off. |
| `tests/ebook.test.js` | Download as e-book: which chapters go in (bought chapters the author removed, labelled in their usual place; never drafts or locked ones the reader doesn't have), pictures only from the chapter's own site, the public page as the book's link, and a whole book made from the spec's example novel with and without a reader's personal copy (the bought chapter, notes, volumes, cover and picture in it, news left out, and no personal link anywhere in the file). |
| `tests/account.test.js` | Reader accounts: the address typed, finding the service (every address on its own site), signing in (PKCE, state, nonce, the granted permissions read back), the sign-in checked with real ES256, RS256 and EdDSA keys and every way it can be wrong (another service or app, old, replayed, an algorithm the key doesn't have), refresh tokens rotating, signing out, Library sync against a pretend service (first save, nothing to send, 304, another device saving in between, unlock links never sent or wiped without permission), review requests only to the service, plain words. |
| `tests/seal.test.js` | Seals through the app's own loading: new, same, missing, unreachable, changed after sealing (never shown, the last good copy kept), someone else's, a new seal with and without the old one's or a spare key's word, and moved novels proven by the seal or by the author's own page. |
| `tests/vectors.test.js` | The spec's shared test files (`tests/vectors/`) for links, merging Libraries, seals, new seals and moves, against this app's own code. |
| `tests/same-host.test.js`, `tests/author-says.test.js`, `tests/report.test.js`, `tests/backup.test.js` | Whose folder is whose on a service many authors share; the next chapter, how a story was made and AI wishes in plain words; who gets a report and what the app says about it; the backup file, there and back. |
| `tests/account-provider.test.js` | The same code against the spec repo's reference account provider, running for real: this app's client info accepted, signing up, cancelling and signing in through its pages, the sign-in's signature checked, two devices syncing (one without permission for unlock links, which keeps them safe), a save refused as out of date then merged and saved, refresh rotation, writing, changing and deleting a review, and signing out. |
| `tests/comments.test.js` | Comments: a chapter's own comments before the novel's, none means no section, posting only where the sign-in counts, page and item addresses, the spec's example page, careful reading (broken, repeated, oversized and removed comments), two-level threads (and loops), counts beside paragraphs only for the current version, the text rules (matching the reference host), reading without a token, posting/liking/deleting/reporting with the token only on the comments site, and comment text shown with inline styles only. |
| `tests/novel-cache.test.js` | A novel the reader opens again is fetched fresh after a minute (the 15-minute rule is only for automatic checks). |

## A five-minute tour (for testers)

1. Open the app. In Chrome or Edge, **Install app** appears in the top bar (on iPhone: Share → Add to Home Screen). Once installed or visited, the app opens without internet. Press **Start reading** on the front page, then tap *The Salt Lantern* on Home or find it in Discover.
2. Press **Follow**, then **Start reading**. Chapter 1 has a picture. Scroll halfway and go **Home**: the story is at the top, at your place.
3. Open chapter 4: it's locked and lists all eight ways to get it, each with a button. (To try buying for real in test mode, run the spec repo's host with a novel that has locked chapters and start this app with `DEV_HOSTS`; see `server/dev-server.js`. Pay with the test card, and you come back to the chapter, unlocked. Try **Give as a gift**, open the gift link in another browser, and **Restore access** in a third.)
4. In the Library, choose **Add a story from a link or file**, open *For testers: sample links*, and tap **An unlock link**. Chapter 4 now opens, and appears under **Unlocked** in your Library.
5. In **You → Back up**, press **Save a backup**, then **Add a backup** with that file: nothing is lost or doubled.
6. In a chapter, tap the page and press **Listen** (then **More** for the voice, speed and a sleep timer), and try **Aa**: change the colours, font, size and spacing and watch the chapter change behind the panel; choose **Turn pages** and tap the right side of the screen. Select some words to highlight them (pick a colour, add a note) or press **Share** for a quote picture, press **Bookmark**, and tap an underlined name to see who it is. Your marks are listed under **You**.
7. With the spec repo's provider running (see [Reader accounts](#reader-accounts-library-sync-and-reviews)), press **Make a free account** on **You**. Open the app in a second browser and sign in again: your Library arrives. On a novel page, **Review this story**, then **Change it** or **Delete**.
8. On *The Salt Lantern*, chapter 2 (*The Second Path*) has readers' comments at the end: the author's reply is highlighted, a spoiler waits for a tap, and paragraph 15 has a count beside it. With the spec repo's host running (see step 3), write a comment, press **Sign in and post**, and you come back with your words still there.
9. Still in a chapter, open **More** and choose the automatic scroll: the text scrolls by itself (− and + change the speed; touch the screen to hold it). On a computer, press `?` for the keyboard shortcuts, then try → and Space. On a phone, swipe sideways for the next chapter.
10. In the Library, search your novels, sort them, try the filters and switch between covers and a list. On a novel page, use **Add to a shelf**; open the shelf from the Library and try **Share this shelf**. Open *Alice* chapter 5 after a long break to see **Previously…**, and read to the end of a chapter for **Up next**. **You** now shows today's reading; set a daily goal there.
11. On *Pride and Prejudice*, press **Save for offline**: all 61 chapters are saved on the device. **Download as e-book** makes one EPUB file of it for any e-reader, and **Find in this novel** searches all of it. **Settings → Storage on this device** shows the space used per novel, with **Free up space** (finished chapters and novels you don't follow) and **Remove**.
12. On *The Salt Lantern* page, open **Read offline or share** and **Save a copy**. Then open http://localhost:8080/dev-sites/down/saltlantern.example to pretend the author's site is down, and reload the novel: it still works from the saved copy, and **Get a backup copy** fetches a checked copy from another site. Bring it back with `/dev-sites/up/saltlantern.example`.
13. Unusual and hostile novels: open the *edge-case list* link on the Open screen and paste any of its links.
14. With the [author app](https://github.com/Yashjadeja7/open-serial-author) running and its `READER_APP_URL` pointing here, press **Preview in Serial Reader** on a novel: this app opens in a new window, checks the copy, and shows it with a "Preview from your writing desk" banner. A desk other than the one in the settings is asked about first.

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
app/                 the app (served at /): upload this folder to host it
  index.html         the front page and the app's frame; styles.css, welcome.css, fonts/, manifest.webmanifest, icon.svg, icons/
  _headers           security headers for Netlify and Cloudflare Pages (made from hosting/headers.json)
  sw.js              service worker: the app's own files for offline start; never authors' chapters (alerts only ask for novel files)
  js/boot.js         front page or app: decided before anything is drawn
  js/views-welcome.js  fills the front page from the catalogs
  js/views-home.js, views-lines.js, views-discover.js, views-library.js, views-you.js   the main screens
  js/stories.js      the stories the app knows right now, from every catalog, and the rows made from them
  js/clubs.js, js/views-clubs.js   clubs: codes and links, joining, starting one, its owner's screens
  js/covers.js, js/art.js   covers, the colour taken from them, and a drawn cover when a novel has none
  js/icons.js        the one icon set
  js/pwa.js          installing ("Install app"), "A new version is ready: Reload", links shared in from other apps
  js/lib/            the spec repo's reference code, unchanged except module lines
  js/config.js       the host's settings (config.json) and their defaults
  js/preview.js      "Preview in Serial Reader": the messages with the writing desk, checked
  js/views-preview.js  the #/preview screen
  js/connect.js      buying, gifts, restoring and signing in on authors' sites: PKCE, state, the code swap, tokens per site
  js/views-connect.js  the buttons, the screen readers come back to, gift links, "Support the author"
  js/account.js      reader accounts: finding the service, signing in, checking the sign-in, tokens, Library sync, review requests
  js/views-account.js  "Your account", the screen after signing in, when to sync
  js/views-saved.js  where your reading is saved, said on You, in the Library and after a chapter
  js/backup.js, js/views-backup.js   the backup file (docs/backup.md)
  js/author-says.js  the next chapter, how a story was made, what its author asks of AI
  js/report.js, js/views-report.js   "Report this story": who has it now, and what they can do
  js/same-host.js    what one author controls: a website, or an @ folder on a shared one
  js/views-help.js   Help
  js/comments.js     comments: where they are, reading pages safely, threads, paragraph counts, text rules, requests
  js/views-comments.js  comments under chapters and on novel pages, counts beside paragraphs, posting
  js/ebook.js        Download as e-book: what goes in, pictures, the book (with lib/epub.js, the spec's EPUB builder)
  js/views-ebook.js  the "Download as e-book" button on novel pages
  js/library-tools.js  search, sort and filters for the Library's Following list
  js/find.js         Find in this novel: paragraphs, matching, snippets (rules only)
  js/views-find.js   the Find box on novel pages
  js/translate.js    the browser's own translator: languages, availability, translating paragraphs
  js/views-translate.js  Translate while reading, labelled as a machine translation
  js/quote-card.js   quote pictures: what may be quoted, fitting the words, layout and drawing
  js/views-quote.js  the Share as a picture sheet: preview, looks, share or save
  js/alerts.js       New chapter alerts: turning them on, background checks, the number on the icon
  js/alert-list.js   the list of novels the service worker checks
  alerts-sw.js       the service worker's part: checking in the background, notifications, taps
  js/stats.js        Your reading: days, time, words, chapters, streaks and the goal (rules only)
  js/views-stats.js  counting while reading, the Library card and the "Your reading" screen
  js/views-listen.js the Listening sheet (voice, speed, sleep timer) and lock-screen controls
  js/pictures.js     pictures from novel files and previews, kept on the device and shown when the site has none
  js/net.js          fetching files (and mapping test hosts, only on this computer)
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
  js/speech.js       read-aloud with the device's voices: sentences, the sentence mark, sleep timer, going on
  js/reading-settings.js  themes, fonts, sizes, spacing, scroll or pages: rules and CSS variables
  js/views-display.js     the "Aa" controls (reading sheet and Settings)
  js/pager.js        turning pages: the chapter in screen-wide columns, taps, swipes, wheel
  js/reader-keys.js  keyboard shortcuts while reading, and the "?" list
  js/gestures.js     sideways swipes for chapters (and the rule page turns share)
  js/autoscroll.js   scrolling by itself, in lines a minute, or turning pages when due
  js/screen.js       full screen, and keeping the screen on while reading
  js/sheet.js        the bottom sheet used for Aa, notes and highlights
  js/marks.js        bookmarks, highlights, notes and shelves (readers §11–12)
  js/text-map.js     links the chapter on screen to its plain text, so highlights can be saved and found again
  js/novel-cache.js  how long a downloaded novel is reused when the reader opens it again
  js/views-*.js      the screens
server/dev-server.js tiny local server for the app and the test hosts (DEV_HOSTS, DEV_PROVIDERS for real local servers)
server/static-server.js  the production server (Docker): the app's files with the headers, nothing else
hosting/headers.json the one header policy for every host
tools/write-config.mjs   environment variables -> app/config.json (and app/openserial-client.json from APP_URL)
tools/hosting-files.mjs  hosting/headers.json -> vercel.json and app/_headers
vercel.json, netlify.toml, Dockerfile, .github/workflows/pages.yml   each host's own file
test-sites/          test novels
tests/               automated tests
docs/                edge-case checklist and what building this taught us
```

Safety, in short: chapter text is never inserted as HTML; pictures must be on the chapter's own host and are shown with `<img>`; the page has a strict content security policy; personal links are never shown or shared; share links always use the public page.

## Discover

The **Discover** tab searches the catalogs you add (signed lists of stories, spec section 8) on your device, so it's private and works offline. It shows the standard lists (New, Recently updated, Popular, Rising, Completed, Free to start), genre chips, and a search box with filters and sorts.

Which catalogs, reading list, directories and review services the app starts with is up to whoever hosts it: see [Settings](#settings).

**Clubs** are lists people share: *Discover → Clubs* joins one with a six-digit code, a link or a QR code, and *Start one* makes a new one from just a name. A club's stories show up on Home, in Discover and in search. Put a story in from its own page (**•••**, then *Add to a club*). The app comes with one, the main club of the public service, which is where new novels appear. How they work: `clubs/` in the spec repo.

## Docs

- [docs/edge-case-checklist.md](docs/edge-case-checklist.md): every "Spec only" edge case that applies to a reader app, and whether this app covers it.
- [docs/building-notes.md](docs/building-notes.md): what building this app taught us, including problems and suggestions for the standard.
- [docs/reading-stats.md](docs/reading-stats.md): how reading stats are kept in the Library backup file (an extension other apps ignore).

## Design

White, ink and one highlighter yellow; the rest of the colour comes from the novels' covers. Text is short, icons come from one set, and nothing is boxed twice. Themes: light, sepia, dark and true black, or the same as the device. The fonts (Bricolage Grotesque, Figtree, Literata; Open Font License) are files in `app/fonts/`; nothing is loaded from anywhere else.

| Width | Layout |
|---|---|
| Phone | A bar with four tabs at the bottom; covers in rows you swipe; sheets that rise from the bottom |
| Tablet and desktop | The tabs move to the top; wider rows and grids; while reading, one centred column |

The reading view hides its slim top and bottom bars while you scroll down (tap the text or scroll up to bring them back). It shows a progress line and "minutes left", restores your place to the exact paragraph, and keeps space for pictures while they load so the text doesn't jump.

## License

The app's code is under the **Apache License 2.0**, the same as the code in the Open Serial spec repo (the reference code in `app/js/lib/` comes from there). The classic novels in `test-sites/` are in the public domain. The Salt Lantern and Tamsin Vale examples come from the spec repo and keep the terms stated in their own files.

## Not done yet

Music for moods, real network peer-to-peer (the app can save and open copies as files, but can't download magnet or similar links), confirming moves by signing key, and re-finding a novel through its author profile when the old host disappears. See the checklist for details.
