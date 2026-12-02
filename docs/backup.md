# Backup and restore

**Settings → Backup** exports the data Jellyfin TV keeps on this device and
account, and restores it later. The file is versioned JSON, and every category
can be included on export or restored on import.

The features that only exist on the server — watch history, favourites, resume
points, users and libraries — are not in the file. They already follow the
Jellyfin account.

> **The exported format is a compatibility promise.** A file exported today must
> still import in every later version. Never change the meaning of a field in a
> shipped format version. When a shape has to change, add a new version and keep
> the parser for every older one. `src/shared/__fixtures__/backup-v1.json` and
> its test are frozen: do not edit them to match new code.

## What can be exported

| Section | Stored in | Scope |
|---|---|---|
| `settings` | `settings.json` | This device |
| `calendarInterests` | `calendar-interest.json` | This account |
| `calendarHidden` | `calendar-hidden.json` | This account |
| `stopped` | `watching.json` | This account |

Excluded on purpose:

- Jellyfin session tokens and the TMDb API key (`session.bin`, `secrets.bin`).
- Home, page and calendar caches, and the pending playback-progress queue. They
  are regenerated or transient.
- The per-install device id.
- Everything the Jellyfin server already keeps.

## File format, version 1

```json
{
  "format": "jellyfin-tv-backup",
  "version": 1,
  "exportedAt": "2026-12-02T18:30:00.000Z",
  "appVersion": "1.2.0",
  "account": {
    "serverId": "a1b2c3",
    "serverName": "Living Room",
    "userId": "u-42",
    "userName": "carlo"
  },
  "data": {
    "settings": { "...": "the device settings" },
    "calendarInterests": [
      { "id": "tmdb:9001", "title": "Ashfall", "ids": { "tmdb": "9001" } }
    ],
    "calendarHidden": [{ "id": "series-1", "title": "Ashfall" }],
    "stopped": [
      {
        "id": "series-3",
        "kind": "series",
        "title": "The Long Winter",
        "stoppedAt": 1764700000000
      }
    ]
  }
}
```

- `format` and `version` identify the contract.
- `account` is informational. It lets the import prompt say when a file came
  from another account. It is not a gate: lists still restore to the signed-in
  account.
- `data` holds only the sections the viewer chose on export. A missing section
  stays missing; an empty list means "restore this list as empty".
- Unknown sections and unknown fields are ignored, so a newer file can be read
  by a build that knows less.
- A file whose `version` is newer than the running build is refused with a
  readable message rather than guessed at.

### Rules for changing the format

1. Backward-compatible additions stay in the same version: a new optional
   section, a new field in an existing object, or a missing field with a safe
   default. Older builds ignore what they do not know.
2. Anything that redefines an existing field bumps `version` and gets a new
   frozen fixture. Keep parsing every previous version forever.
3. Never rewrite or reinterpret a field in a shipped export. Import must keep
   producing the same meaning it did on the day the file was written.
4. Test each new version against its frozen fixture **and** keep the old
   fixtures in the test suite. A frozen test may only be deleted when the app
   promises to stop reading that version, which this project does not.

## Import behavior

- Import reads the file and lists the sections it contains. Only those can be
  selected.
- Importing a section **replaces** the current section for the signed-in
  account. Sections that are not selected are untouched.
- Settings replace the device settings with the values in the file; missing or
  malformed fields fall back to defaults.
- Stopped items and calendar lists are normalized with the same code as the
  local stores, so an old file cannot put a malformed entry on disk.
- A failed read (not JSON, not a Jellyfin TV backup, newer format) changes
  nothing.

## Testing the contract

- `src/shared/__fixtures__/backup-v1.json` is a real v1 file and is never
  updated to match new code.
- `src/shared/backup.test.ts` asserts what that file means. It is a frozen test:
  a failure means either the old file would import differently, or a new
  version was added without keeping v1.
- `src/main/backup.test.ts` covers the file writer, import replacement and the
  sections that are reported as skipped.
