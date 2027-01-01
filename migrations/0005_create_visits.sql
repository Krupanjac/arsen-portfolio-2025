-- One row per visit, for the Dashboard's Results tab; visit.js deletes rows older than 90 days.
-- key is random and made for one visit: it only joins what is done later to its row, and doesn't
-- connect two visits of the same person. No address, no name.
CREATE TABLE IF NOT EXISTS visits (
  key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL, -- epoch seconds
  source TEXT NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  lang TEXT NOT NULL,
  did TEXT NOT NULL DEFAULT '' -- ' section:projects project:7 action:resume'
);
CREATE INDEX IF NOT EXISTS visits_created_at ON visits (created_at);
