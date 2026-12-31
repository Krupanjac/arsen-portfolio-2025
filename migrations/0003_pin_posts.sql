-- Migration: projects pinned to the top of the archive. NULL is not pinned; the lowest number comes first.
ALTER TABLE posts ADD COLUMN pinned INTEGER;
