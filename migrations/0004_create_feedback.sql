-- One row per person who answered the questions on the site. The name and the note are optional.
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL, -- epoch seconds
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  design INTEGER CHECK (design BETWEEN 1 AND 5),
  performance INTEGER CHECK (performance BETWEEN 1 AND 5),
  relationship TEXT,
  name TEXT,
  note TEXT,
  lang TEXT
);
CREATE INDEX IF NOT EXISTS feedback_created_at ON feedback (created_at);
