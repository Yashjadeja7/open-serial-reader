# Serial Reader

The first reader app for the **Open Serial** standard: follow web novels from any author's own site and read them in one place. No account needed. With a free one, your stories and places are on every device.

It is a plain web app (HTML, CSS and JavaScript, no packages) built to **prove the standard works in a real app** before the standard is marked 1.0 final. It is also meant to be read: if you are building a reading app, [service.js](app/js/service.js) is the part to start with.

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

**Follow and read**
- Novels from any author's own site in one Library, with your place, new chapters and what you unlocked. Search, sort, filters and shelves.
- Works offline. Chapters you open are kept, and *Save for offline* keeps a whole novel. *Find in this novel* searches everything that's saved.
- Installs like an app. If you turn them on, it tells you about new chapters.

**Your way of reading**
- Five themes, fonts, sizes and spacing. Scroll or turn pages, by hand, by keyboard or by itself.
- *Listen* reads aloud with the device's voices, with a sleep timer.
- Highlights, notes, bookmarks, a quote as a picture, and the whole novel as an e-book.
- Comics that scroll: slices touch, nothing jumps while they load, and each picture is checked against the author's fingerprint. *Listen* reads what is said in them. Before a whole comic is saved, you see how big it is. (The format is a [draft](https://github.com/Yashjadeja7/open-serial/blob/main/spec/drafts.md#d10-comics).)
- Where the browser can translate, a chapter in your language, made on the device and labelled as a machine translation.

**With the author**
- Buy, gift and restore on the author's own site, and come straight back to the chapter. A chapter you bought stays in your list, even if the author removes it later.
- Comments, the author's own. Counts sit beside the paragraphs, and spoilers wait for a tap.
- Seals, said plainly: "Same seal as last time". A story changed after it was sealed isn't shown, and a new seal is a question for you, not a guess.
- *Report this story* says who gets the report, and what they can do about it.

**Yours**
- No account needed. A free one brings stories, places and notes to all your devices. *Back up* saves everything in one file.
- No analytics. Nothing leaves the device except requests to authors' sites, and to the account service if you sign in to one.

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

**Headers.** `hosting/headers.json` is the one policy. `node tools/hosting-files.mjs` writes it into `vercel.json` and `app/_headers`, the two servers read it directly, and a test checks that they all match. Screens are `#/` addresses, so no host needs rewrites.

### Letting readers buy and sign in

Authors' sites and account services need to know which app is asking, and where they may send readers back. So each copy of the app has a small public file next to `index.html`, `openserial-client.json`. The build writes it from `APP_URL`, or from the address Vercel or Netlify gives it. There is nothing to register and no secret. By hand it looks like this:

```json
{ "spec": "1.0", "kind": "client", "client_id": "https://reader.example/openserial-client.json", "name": "Serial Reader", "website": "https://reader.example/", "return_to": ["https://reader.example/"] }
```

Without the file, buying still works: the author's site shows the unlock link, and the reader pastes it under **Open a link**.

`ACCOUNTS_URL` can be any service that follows the standard's account rules, such as the [reference one](https://github.com/Yashjadeja7/open-serial/tree/main/provider). To try it on your computer:

```
OPENSERIAL_ISSUER=http://localhost:7200 OPENSERIAL_DEV_LOCALHOST=1 node "../Web novel/provider/server.mjs"
```

```
ACCOUNTS_URL=http://localhost:7200 npm start
```

The writing desk's *Preview in Serial Reader* opens this app in a new window and hands it a novel without any upload. The desk named in `AUTHOR_APP_URL` opens straight away, and any other is asked about first. What the two apps share: [connected apps](https://github.com/Yashjadeja7/open-serial/blob/main/docs/connected-apps.md).

## How it's built

`app/` is the whole app: plain files, no build. Every file in `app/js/` says at its top what it does, and a name tells you which kind it is.

| Files | What they are |
|---|---|
| `views-*.js` | The screens. They draw, and ask the others for everything |
| `service.js` | Loading novels and chapters: from the device first, then fresh, each file once |
| `novel.js`, `open-link.js` | Reading what authors publish, and opening any kind of link |
| `permanence.js`, `copies.js`, `lib/` | Seals and saved copies. `lib/` is the standard's own reference code, unchanged except for its module lines |
| `library.js`, `store.js`, `file-store.js` | What's kept on the device: the Library and settings, and offline copies in the browser's database |
| `account.js`, `connect.js` | Signing in: to an account service, and to an author's own site |
| `text-view.js`, `picture-loader.js` | Chapter text on the page. It builds elements and never inserts HTML. A comic's pictures are brought by the second, the ones on screen first |
| `pager.js`, `comic-pager.js` | Turning pages: a text's, and a comic's with two side by side, zoom, and pages that turn from right to left |
| `checker.js` | When to ask an author's site again |
| `sw.js`, `alerts-sw.js` | Starting without internet, and alerts. Authors' chapters never go through it |

How it stays quick with thousands of chapters, with the measured numbers: [docs/performance.md](docs/performance.md).

Safety, in short: chapter text is never HTML. Pictures must be on the chapter's own site. The page has a strict content security policy. Personal links are never shown or shared.

### If you build a reading app yourself

The traps we fell into, so you don't have to. More in [what we learned](https://github.com/Yashjadeja7/open-serial/blob/main/docs/learnings.md).

- **Run the shared test files against your own screen code**, not only against the parser. A tiny fake document is enough.
- **Keep two addresses apart:** the public one (Library, share links) and the one you happen to download from (a mirror, a saved copy).
- **"New chapters" needs memory of every id you ever saw**, not just the last list, because entries move into archives.
- **Keep the byte-order mark when you check a fingerprint.** Browsers drop it when they decode text (`ignoreBOM: true`).
- **Check first, save after.** When a novel no longer fits its seal, keep showing the last copy that did.
- **"The same site" needs one function.** On a service many authors share, the border is the author's `@` folder.
- **Merge before every upload**, and send back what you don't understand. Another app may have put it there.
- **Refresh a sign-in in one tab** (Web Locks). The others wait and read the new one.
- **Test first lines in other scripts.** Our rule for skipping headings threw away every story in Hindi, Japanese and Arabic.

## Test it

```
npm test
```

550 tests, no packages. They include the standard's shared test files, and signing in and syncing against the real reference account service.

After changing anything in `app/`, run `node tools/stamp-sw.mjs`. It gives the app a new version, so installed copies offer "Reload". A test reminds you if you forget.

To click through it by hand, `npm start` and open *The Salt Lantern*: chapter 1 has a picture, chapter 2 comments, chapter 4 is locked in eight ways, and *Library → Add a story from a link or file* has links that unlock it. *The Star That Slipped* is a small comic (`https://tamsinvale.example/star-that-slipped/novel.json`). To see what happens when an author's site is down, open http://localhost:8080/dev-sites/down/saltlantern.example and load the novel again (`/dev-sites/up/…` brings it back). `edge.example` is full of broken and hostile files.

The pretend sites are listed in `dev-sites.json`. The classics in `test-sites/` are public domain, and were made with `node tools/make-classics.mjs <folder>`.

## Discover and clubs

**Discover** searches the catalogs you add (signed lists of stories) on your device, so it's private and works offline. **Clubs** are lists people share: join one with a six-digit code, a link or a QR code, or start one from just a name. The app comes with one, the main club of the public service, which is where new novels appear. How they work: [`clubs/`](https://github.com/Yashjadeja7/open-serial/tree/main/clubs).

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

- Finding a novel again through its author's page when the old site is gone without a word ([core §13](https://github.com/Yashjadeja7/open-serial/blob/main/spec/1-core.md)). A move the author announces works.
- "Mark as unread".
- Moods and music.
- Downloading copies over peer-to-peer networks. Saving and opening them as files works.
