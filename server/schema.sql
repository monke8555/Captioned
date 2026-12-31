CREATE TABLE IF NOT EXISTS captions (
  id TEXT PRIMARY KEY,
  caption TEXT NOT NULL,
  type TEXT NOT NULL,
  article TEXT NOT NULL,
  article_link TEXT NOT NULL,
  image_link TEXT NOT NULL,
  image_source_page TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  added TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- One row for each caption an install has liked (1), disliked (-1) or saved.
CREATE TABLE IF NOT EXISTS reactions (
  caption_id TEXT NOT NULL,
  device TEXT NOT NULL,
  vote INTEGER NOT NULL,
  saved INTEGER NOT NULL,
  changed TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (caption_id, device)
) WITHOUT ROWID;

-- Goes up with every change to the captions, so apps only download the list when it is new.
CREATE TABLE IF NOT EXISTS list (version INTEGER NOT NULL);
INSERT INTO list SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM list);
