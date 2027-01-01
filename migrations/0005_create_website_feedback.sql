CREATE TABLE IF NOT EXISTS website_feedback (
  aspect TEXT NOT NULL CHECK (aspect IN ('design', 'performance', 'relationship')),
  value TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (aspect, value)
) WITHOUT ROWID;
