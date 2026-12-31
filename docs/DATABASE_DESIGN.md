# Database

SQLite file `graceland.db` in the data folder; WAL, `foreign_keys=ON`, `synchronous=NORMAL`, versioned by `PRAGMA user_version`. Migrations are ordered, forward-only and each run in a transaction; a copy of the file is kept before migrating an existing database.

| Table | Notes |
|---|---|
| songs, song_sections, song_arrangements | sections cascade; order in `position` |
| bible_translations, bible_books, bible_chapters, bible_verses | verses keyed (translation, book, chapter, verse); FTS5 `bible_fts` |
| bible_passages | history and favourites |
| presentations, slides, slide_elements | cascade; background, transition and element style are JSON validated by zod on read and write |
| themes | built-ins are rewritten at startup and refused for update or delete |
| media_assets, media_collections, media_collection_items | `file_name` is generated, never the user's |
| services, service_items | item payload JSON; references are soft so deleting a song leaves a visible "missing" item, not a silent gap |
| announcements, settings, recent_files, backup_records | |

All text search is Unicode-aware and case-insensitive (SQLite `LIKE` is ASCII-only, so Cyrillic needs FTS or a folded column).

## Bible JSON format

`{ "format":"Graceland-bible", "version":1, "code", "name", "language", "copyright", "books":[{ "number", "name", "chapters":[["verse 1","verse 2",…],…] }] }`. An empty string means the translation omits that verse.

## Version 2 (0.2)

`song_sections.translation` holds the second language. `bible_passages` stores where a reading ends when it runs into a later chapter; its unique key includes that. The file from before the change is kept as `graceland.db.v1.bak`.

## Version 3 (0.3)

Three `share_*` tables hold what this computer last had in common with the shared folder, its conflicts and its problems. They never travel in the folder.
