CREATE TABLE IF NOT EXISTS project_file_versions (
  id UUID PRIMARY KEY,
  file_id UUID NOT NULL REFERENCES project_files(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  content TEXT NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(file_id, revision)
);
CREATE INDEX IF NOT EXISTS project_file_versions_recent_idx ON project_file_versions(file_id, revision DESC);

INSERT INTO project_file_versions(id,file_id,revision,content,created_by)
SELECT gen_random_uuid(),f.id,1,f.content,NULL
FROM project_files f
WHERE NOT EXISTS (
  SELECT 1 FROM project_file_versions v WHERE v.file_id=f.id
);
