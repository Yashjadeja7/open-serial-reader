# Why it opens quickly

Two rules, and everything else follows from them.

1. **Nothing twice.** A file on this device that is still the right one isn't asked for again. The novel file says which are: every chapter and every archive has a fingerprint in it.
2. **Nothing in a row that can go side by side.** The novel file, its seal, the author's page and the chapter are asked for together.

## What that means in the code

| | |
|---|---|
| **Show, then check** | A novel opened before appears from the device at once. The author's site is asked at the same time, and the screen changes only if something did |
| **The novel page needs one file** | A long novel's file has its newest chapters and says how many there are in all. The archives with the older ones load when somebody opens the full list, starts at chapter 1, or searches |
| **A link to a chapter loads that chapter** | The archive it's in can be told from `archives[].from` and `to`. The others are left alone |
| **The next chapter is already here** | While you read one, the next one is fetched |
| **Long lists are drawn a piece at a time** | 5,000 rows drawn at once stop a phone for a second. The part you can see comes first |
| **Copies live in the browser's database** | `localStorage` is read whole, before anything else can happen. It holds only the Library and settings |
| **How often a site is asked depends on the novel** | One that changed yesterday is asked every hour or so, one that slept for a year once a day. Never more than every 15 minutes |

## Measured

A phone-like browser: 150 ms to the server and back, 1.6 Mbit/s, a processor four times slower than a laptop's. Time until the words are there, in milliseconds.

| | Before | After |
|---|---|---|
| A new novel, 30 chapters | 893 | 489 |
| Its first chapter | 422 | 354 |
| The same novel again | 745 | 53 |
| The same chapter again | 261 | 101 |
| A new novel, 5,000 chapters | 6,282 | 454 |
| The same one again | 998 | 121 |
| Its chapter 2,501, after 2,500 | 1,355 | 280 |
| A link to its chapter 100, in a new tab | 2,982 | 723 |

One got a little slower: chapter 2,500 opened first of all, from 1,397 to 1,562. Before, the page then froze for a second. Now it never does.

Loaded before that 5,000-chapter novel shows: 28 files and 266 KB before, 3 files and 13 KB after.

The very first visit also has to load the app. A link to a novel then shows it after 2.5 seconds (3.8 before), and a link to chapter 100 of 5,000 after 4.7 (11.1 before).
