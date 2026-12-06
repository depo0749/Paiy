CREATE TABLE IF NOT EXISTS project_files (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path VARCHAR(240) NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id, path),
  CHECK (length(path) > 0)
);
CREATE INDEX IF NOT EXISTS project_files_project_path_idx ON project_files(project_id, path);
