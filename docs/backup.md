# Backup extension (Serial Reader)

**You → Backup** saves one file, `library.json`. It is an ordinary Open Serial Library file ([readers §5](https://github.com/Yashjadeja7/open-serial/blob/main/spec/3-readers.md)), so every Open Serial reader app can open it: stories, places, highlights, notes and shelves. This app adds what the Library format has no place for, as an extension (Open Serial README, rule V5). Other apps ignore it.

**Keep the file to yourself, like a password.** It holds the unlock links to chapters you bought and, if you run a club, the key to it. Sign-ins are never in it.

```json
{
  "spec": "1.0",
  "kind": "library",
  "follows": [],
  "extensions": {
    "https://github.com/Yashjadeja7/open-serial-reader/blob/main/docs/backup.md": {
      "v": 1,
      "settings": { "theme": "dark" },
      "lists": { "https://clubs.example/c/482913/catalog.json": { "link": "https://clubs.example/c/482913/catalog.json", "name": "Night Readers" } },
      "clubs": { "https://clubs.example/c/482913/catalog.json": { "address": "https://clubs.example/c/482913/", "code": "482913" } },
      "left": [],
      "seals": { "urn:uuid:…": ["icNHRSKh…"] },
      "next_seals": {},
      "gifts": [],
      "spots": { "https://saltlantern.example/novel.json": { "entry": "low-tide", "paragraph": 12 } }
    }
  }
}
```

| Field | Meaning |
|---|---|
| `v` | Format version, `1`. |
| `settings` | How chapters look and the app's other choices. Not the reading voice or notifications: those belong to one device. |
| `lists` | Lists shown under Clubs, by catalog address: `link` (with the pinned key, if any), `name`, `maintainer`, `signed`, `updated`, `total`. |
| `clubs` | Which of those lists are clubs, and how to use them. `key` is there only for a club this reader runs. |
| `left` | Lists the reader took off, so the app doesn't bring them back. |
| `seals` | The seal remembered for each novel, by its permanent id. |
| `next_seals` | The author's spare key remembered with it. It can vouch for a new seal. |
| `gifts` | Gift links the reader bought and may still want to pass on. |
| `spots` | The exact paragraph reached in each novel, by address. |

When a file is added, nothing on the device is replaced. New lists, clubs, seals, gifts and spots are added; a seal the device already remembers always wins; a setting is taken only if it was still at its first value here. Reading days travel in their own extension: [reading-stats.md](reading-stats.md).
