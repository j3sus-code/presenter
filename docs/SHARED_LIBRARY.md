# Shared library (0.3)

Several computers share songs, presentations, services, announcements, themes and their media through **any folder they can all reach**: a network folder, Google Drive, OneDrive, Dropbox or a USB stick. No server, no account of ours, no cost. Each computer keeps its complete own library, so everything still works offline and a lost connection never affects a service.

The database file itself is never placed in the folder: SQLite over network or sync folders gets corrupted.

## Folder

```
Graceland shared library/
  Graceland-share.json              { format, version, id }
  items/<area>/<id>.json          { area, id, updatedAt, by, deleted, data }
  media/<sha256>.<ext>            + items/media/<id>.json
  computers/<id>.json             { name, lastSeen, version }
```

- One file per document, written to a temporary name and renamed. Unknown, half-written or newer-version files are skipped and reported, never deleted.
- Files are untrusted input: size limits, schema validation, ids checked before they are used in a path, media checked by content like any import. Links that lead out of the folder are not followed.

## Syncing

- On start, when a document is saved, every 60 s, and on "Sync now". In the background in small steps, and **paused while something is live**: a volunteer's edit at home must not change a running service. It catches up when the show ends.
- For each document the computer remembers the version it last had in common with the folder:

| Changed here | Changed in the folder | Result |
|---|---|---|
| yes | no | Sent |
| no | yes | Taken over |
| yes | yes, same content | Nothing |
| yes | yes, different | **Both kept.** The folder's version keeps the name; this computer's becomes "… (from COMPUTER-NAME)" and the operator is told |
| deleted | unchanged | Deleted there (a marker stays for 180 days) |
| deleted | changed | The changed one comes back |

- A clock that is wrong must not decide anything: versions are compared by content hash and the remembered common version, not by time.
- **Mass deletion guard:** if a sync would delete more than 20 documents and more than a quarter of an area, it stops and asks. A folder that is empty or has another id is treated as unreachable, not as "everything was deleted".
- Before the first join and before any guarded deletion, a backup is made.
- **Not shared:** settings, displays, shortcuts, backups, Bible translations (licences are per church), history, favourites, and sample songs that were never edited.
- Leaving keeps everything on this computer and removes nothing from the folder.

## As built

- Each item file also lists the versions it replaces (`seen`), so two computers writing at the same moment cannot lose an edit unnoticed.
- All media are shared, used or not. The sample service template is not.
- **Restoring a backup turns sharing off**, because the next sync would otherwise undo the restore. Join again afterwards.
- Known limits: the same file imported separately on two computers appears twice after joining. If two people rename the same media file, the folder's name wins and the other is reported. Use the same version of Graceland on all computers: an older one drops fields it does not know when it saves.
