
-- Task pause/cancel states (idempotent)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='tasks_status_check' AND conrelid='tasks'::regclass AND pg_get_constraintdef(oid) LIKE '%paused%') THEN
    ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
    ALTER TABLE tasks ADD CONSTRAINT tasks_status_check CHECK(status IN ('queued','running','paused','blocked','completed','failed','queue_error','cancelled'));
  END IF;
END $$;

-- Project snapshots / backups
CREATE TABLE IF NOT EXISTS project_backups (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reason VARCHAR(24) NOT NULL CHECK(reason IN ('manual','before_approval','before_restore')),
  label VARCHAR(120) NOT NULL DEFAULT '',
  file_count INTEGER NOT NULL CHECK(file_count >= 0),
  total_bytes INTEGER NOT NULL CHECK(total_bytes >= 0),
  files JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS project_backups_recent_idx ON project_backups(project_id, created_at DESC);
