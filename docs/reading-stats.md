# Reading stats extension (Serial Reader)

Serial Reader keeps a small reading history on the device: time spent reading or listening, words read and chapters finished, per day, plus an optional daily goal. It never leaves the device, except inside the Library backup file the reader saves.

In that file it is an extension (Open Serial README, rule V5). The Library format itself doesn't change, and other apps ignore the extension:

```json
{
  "spec": "1.0",
  "kind": "library",
  "follows": [],
  "extensions": {
    "https://github.com/Yashjadeja7/open-serial-reader/blob/main/docs/reading-stats.md": {
      "v": 1,
      "goal": 15,
      "days": {
        "2026-12-22": { "ms": 1260000, "words": 4200, "finished": ["https://saltlantern.example/novel.json#low-tide"] }
      }
    }
  }
}
```

| Field | Meaning |
|---|---|
| `v` | Format version, `1`. |
| `goal` | Daily goal in minutes: 0 (none), 5, 10, 15, 30 or 60. |
| `days` | One entry per day the reader read, keyed by the reader's local date (`YYYY-MM-DD`). |
| `ms` | Time reading that day in milliseconds: a chapter was open, the page was shown, and the reader did something in the last 90 seconds (or it was being read aloud or scrolling by itself). At most 24 hours. |
| `words` | Words passed for the first time on each visit to a chapter. |
| `finished` | Chapters whose end was reached that day, as `<novel address>#<entry id>`; each once. |

When a file is added, the two histories merge: for each day the larger time and word count, and the chapters joined. Days more than about two years old are dropped. The stats are not part of Library sync: the account service only ever sees the Library itself.
