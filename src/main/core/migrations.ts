/** Ordered and forward-only. Index 0 takes the database to user_version 1. Never edit a released entry: append. */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

  CREATE TABLE songs (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL, copyright TEXT NOT NULL, ccli TEXT NOT NULL, key TEXT NOT NULL, tempo INTEGER,
    category TEXT NOT NULL, favorite INTEGER NOT NULL, theme_id TEXT, search_title TEXT NOT NULL, search TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE song_sections (
    song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE, id TEXT NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, text TEXT NOT NULL,
    PRIMARY KEY (song_id, id)
  );
  CREATE TABLE song_arrangements (
    song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE, id TEXT NOT NULL, position INTEGER NOT NULL, name TEXT NOT NULL, section_ids TEXT NOT NULL,
    PRIMARY KEY (song_id, id)
  );

  CREATE TABLE bible_translations (
    id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, language TEXT NOT NULL, copyright TEXT NOT NULL,
    bundled INTEGER NOT NULL, complete INTEGER NOT NULL DEFAULT 0, verse_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE bible_books (
    translation_id TEXT NOT NULL REFERENCES bible_translations(id) ON DELETE CASCADE, number INTEGER NOT NULL, name TEXT NOT NULL,
    PRIMARY KEY (translation_id, number)
  );
  CREATE TABLE bible_chapters (
    translation_id TEXT NOT NULL, book INTEGER NOT NULL, chapter INTEGER NOT NULL, verse_count INTEGER NOT NULL,
    PRIMARY KEY (translation_id, book, chapter),
    FOREIGN KEY (translation_id, book) REFERENCES bible_books(translation_id, number) ON DELETE CASCADE
  );
  CREATE TABLE bible_verses (
    id INTEGER PRIMARY KEY, translation_id TEXT NOT NULL, book INTEGER NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL, text TEXT NOT NULL,
    UNIQUE (translation_id, book, chapter, verse),
    FOREIGN KEY (translation_id, book, chapter) REFERENCES bible_chapters(translation_id, book, chapter) ON DELETE CASCADE
  );
  CREATE VIRTUAL TABLE bible_fts USING fts5(text, content='bible_verses', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
  CREATE TRIGGER bible_verses_ai AFTER INSERT ON bible_verses BEGIN INSERT INTO bible_fts(rowid, text) VALUES (new.id, new.text); END;
  CREATE TRIGGER bible_verses_ad AFTER DELETE ON bible_verses BEGIN INSERT INTO bible_fts(bible_fts, rowid, text) VALUES ('delete', old.id, old.text); END;
  CREATE TABLE bible_passages (
    id TEXT PRIMARY KEY, translation_id TEXT NOT NULL REFERENCES bible_translations(id) ON DELETE CASCADE, book INTEGER NOT NULL, chapter INTEGER NOT NULL,
    verses TEXT NOT NULL, favorite INTEGER NOT NULL DEFAULT 0, in_history INTEGER NOT NULL DEFAULT 1, used_at TEXT NOT NULL,
    UNIQUE (translation_id, book, chapter, verses)
  );

  CREATE TABLE themes (id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, built_in INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL);

  CREATE TABLE presentations (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, theme_id TEXT, song_id TEXT, width INTEGER NOT NULL, height INTEGER NOT NULL,
    search TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE slides (
    presentation_id TEXT NOT NULL REFERENCES presentations(id) ON DELETE CASCADE, id TEXT NOT NULL, position INTEGER NOT NULL, label TEXT NOT NULL,
    background TEXT NOT NULL, transition TEXT NOT NULL, auto_advance_sec REAL, notes TEXT NOT NULL,
    PRIMARY KEY (presentation_id, id)
  );
  CREATE INDEX slides_order ON slides(presentation_id, position);
  CREATE TABLE slide_elements (
    presentation_id TEXT NOT NULL, slide_id TEXT NOT NULL, position INTEGER NOT NULL, type TEXT NOT NULL, media_id TEXT, data TEXT NOT NULL,
    PRIMARY KEY (presentation_id, slide_id, position),
    FOREIGN KEY (presentation_id, slide_id) REFERENCES slides(presentation_id, id) ON DELETE CASCADE
  );
  CREATE INDEX slide_elements_media ON slide_elements(media_id) WHERE media_id IS NOT NULL;

  CREATE TABLE media_assets (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, category TEXT NOT NULL, original_name TEXT NOT NULL, file_name TEXT NOT NULL UNIQUE, thumb_name TEXT,
    mime TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER, height INTEGER, duration_sec REAL, favorite INTEGER NOT NULL, converted INTEGER NOT NULL,
    source_sha TEXT NOT NULL, file_sha TEXT NOT NULL, search TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX media_source_sha ON media_assets(source_sha);
  CREATE INDEX media_file_sha ON media_assets(file_sha);
  CREATE TABLE media_collections (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE media_collection_items (
    collection_id TEXT NOT NULL REFERENCES media_collections(id) ON DELETE CASCADE, media_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
    PRIMARY KEY (collection_id, media_id)
  ) WITHOUT ROWID;

  CREATE TABLE services (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT, is_template INTEGER NOT NULL, notes TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE service_items (
    service_id TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE, id TEXT NOT NULL, position INTEGER NOT NULL, type TEXT NOT NULL, ref_id TEXT, data TEXT NOT NULL,
    PRIMARY KEY (service_id, id)
  );

  CREATE TABLE announcements (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, category TEXT NOT NULL, image_media_id TEXT, theme_id TEXT, display_sec INTEGER NOT NULL,
    starts_at TEXT, expires_at TEXT, is_template INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE recent_files (type TEXT NOT NULL, id TEXT NOT NULL, opened_at TEXT NOT NULL, PRIMARY KEY (type, id)) WITHOUT ROWID;
  CREATE TABLE backup_records (
    id TEXT PRIMARY KEY, file_name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, size INTEGER NOT NULL, includes_media INTEGER NOT NULL, valid INTEGER, reason TEXT NOT NULL
  );
  `,
  // 0.2: second language in songs, readings that run into a later chapter ('' or '4:3').
  `
  ALTER TABLE song_sections ADD COLUMN translation TEXT NOT NULL DEFAULT '';

  CREATE TABLE bible_passages_new (
    id TEXT PRIMARY KEY, translation_id TEXT NOT NULL REFERENCES bible_translations(id) ON DELETE CASCADE, book INTEGER NOT NULL, chapter INTEGER NOT NULL,
    verses TEXT NOT NULL, until TEXT NOT NULL DEFAULT '', favorite INTEGER NOT NULL DEFAULT 0, in_history INTEGER NOT NULL DEFAULT 1, used_at TEXT NOT NULL,
    UNIQUE (translation_id, book, chapter, verses, until)
  );
  INSERT INTO bible_passages_new (rowid, id, translation_id, book, chapter, verses, favorite, in_history, used_at)
    SELECT rowid, id, translation_id, book, chapter, verses, favorite, in_history, used_at FROM bible_passages;
  DROP TABLE bible_passages;
  ALTER TABLE bible_passages_new RENAME TO bible_passages;
  `,
  // 0.3: what the shared library needs to know about each document.
  `
  CREATE TABLE share_base (
    area TEXT NOT NULL, id TEXT NOT NULL, hash TEXT NOT NULL, seen TEXT NOT NULL, taken_at TEXT, taken_from TEXT,
    PRIMARY KEY (area, id)
  ) WITHOUT ROWID;
  CREATE TABLE share_conflicts (id TEXT PRIMARY KEY, area TEXT NOT NULL, name TEXT NOT NULL, copy_name TEXT NOT NULL, at TEXT NOT NULL);
  -- Codes of translations met so far, so a service keeps its translation after that one was removed here.
  CREATE TABLE share_translations (id TEXT PRIMARY KEY, code TEXT NOT NULL) WITHOUT ROWID;
  `,
];
