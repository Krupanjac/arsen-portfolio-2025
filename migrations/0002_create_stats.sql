-- Migration: daily totals for the Dashboard's Overview. No row describes a visitor: a row is
-- "on this day, this many of this".
-- kind: page (visit, view), source, country, device, lang, section, project (a post id), action

CREATE TABLE IF NOT EXISTS stats (
  day TEXT NOT NULL,   -- YYYY-MM-DD in Belgrade
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, name)
) WITHOUT ROWID;
