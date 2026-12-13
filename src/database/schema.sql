-- ProductPilot AI local SQLite schema

CREATE TABLE IF NOT EXISTS projects (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  category          TEXT NOT NULL DEFAULT 'Rings',
  material          TEXT NOT NULL DEFAULT 'Yellow Gold',
  notes             TEXT DEFAULT '',
  original_filename TEXT,
  original_path     TEXT,
  original_width    INTEGER,
  original_height   INTEGER,
  cutout_path       TEXT,
  cutout_status     TEXT DEFAULT 'none',
  style             TEXT DEFAULT 'white-studio',
  background        TEXT DEFAULT 'Auto (match style)',
  lighting          TEXT DEFAULT 'Soft Studio',
  composition       TEXT DEFAULT 'Centred hero shot',
  aspect_ratio      TEXT DEFAULT '1:1',
  output_format     TEXT DEFAULT 'png',
  mode              TEXT DEFAULT 'studio',
  last_prompt       TEXT,
  model             TEXT,
  status            TEXT DEFAULT 'draft',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS generations (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'photo',
  style         TEXT,
  mode          TEXT,
  file_path     TEXT NOT NULL,
  filename      TEXT,
  format        TEXT,
  width         INTEGER,
  height        INTEGER,
  bytes         INTEGER,
  prompt        TEXT,
  model         TEXT,
  status        TEXT DEFAULT 'complete',
  error         TEXT,
  parent_id     TEXT,
  created_at    TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_generations_project ON generations(project_id);
CREATE INDEX IF NOT EXISTS idx_generations_created ON generations(created_at);

CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL
);
