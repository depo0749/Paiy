CREATE TABLE IF NOT EXISTS users(id UUID PRIMARY KEY,email VARCHAR(320) NOT NULL UNIQUE,display_name VARCHAR(120) NOT NULL,password_hash TEXT,github_id BIGINT UNIQUE,github_login VARCHAR(100),avatar_url TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS projects(id UUID PRIMARY KEY,owner_id UUID REFERENCES users(id) ON DELETE CASCADE,name VARCHAR(120) NOT NULL,description TEXT NOT NULL DEFAULT '',repository_url TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS projects_owner_updated_idx ON projects(owner_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS tasks(id UUID PRIMARY KEY,project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,kind VARCHAR(32) NOT NULL CHECK(kind IN ('ai','build','test','minecraft','unity','game')),status VARCHAR(24) NOT NULL CHECK(status IN ('queued','running','blocked','completed','failed','queue_error')),payload JSONB NOT NULL DEFAULT '{}'::jsonb,result JSONB,error TEXT,attempts INTEGER NOT NULL DEFAULT 0,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS tasks_project_created_idx ON tasks(project_id,created_at DESC);CREATE INDEX IF NOT EXISTS tasks_status_updated_idx ON tasks(status,updated_at);
CREATE TABLE IF NOT EXISTS ai_connections(id UUID PRIMARY KEY,user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,provider VARCHAR(32) NOT NULL CHECK(provider IN ('openai','anthropic','google','openai-compatible')),label VARCHAR(80) NOT NULL,model VARCHAR(160) NOT NULL,base_url TEXT NOT NULL,encrypted_api_key TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS ai_connections_user_created_idx ON ai_connections(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS project_files(id UUID PRIMARY KEY,project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,path VARCHAR(240) NOT NULL,content TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(project_id,path),CHECK(length(path)>0));
CREATE INDEX IF NOT EXISTS project_files_project_path_idx ON project_files(project_id,path);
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

CREATE TABLE IF NOT EXISTS github_accounts(
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  github_id BIGINT NOT NULL,
  login VARCHAR(100) NOT NULL,
  avatar_url TEXT,
  encrypted_access_token TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,github_id)
);
CREATE INDEX IF NOT EXISTS github_accounts_user_created_idx ON github_accounts(user_id,created_at DESC);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS github_account_id UUID REFERENCES github_accounts(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS github_owner VARCHAR(100);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS github_repo VARCHAR(100);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS github_branch VARCHAR(255);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS github_commit_sha VARCHAR(64);

CREATE TABLE IF NOT EXISTS project_change_proposals (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  connection_id UUID REFERENCES ai_connections(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','stale')),
  summary TEXT NOT NULL,
  changes JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS project_change_proposals_recent_idx ON project_change_proposals(project_id,created_at DESC);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS progress SMALLINT NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS task_logs (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  level VARCHAR(12) NOT NULL CHECK(level IN ('info','warn','error')),
  message VARCHAR(2000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS task_logs_recent_idx ON task_logs(task_id,created_at DESC);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS checkpoint JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE TABLE IF NOT EXISTS ai_conversations (
 id UUID PRIMARY KEY,
 project_id UUID NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS ai_conversation_messages (
 id UUID PRIMARY KEY,
 conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
 role VARCHAR(12) NOT NULL CHECK(role IN ('user','assistant')),
 content TEXT NOT NULL,
 task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
 connection_id UUID REFERENCES ai_connections(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 UNIQUE(task_id,role)
);
CREATE INDEX IF NOT EXISTS ai_conversation_messages_recent_idx ON ai_conversation_messages(conversation_id,created_at DESC);


CREATE TABLE IF NOT EXISTS project_artifacts (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  file_name VARCHAR(180) NOT NULL,
  content_type VARCHAR(120) NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  sha256 VARCHAR(64) NOT NULL,
  content BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(task_id, file_name)
);
CREATE INDEX IF NOT EXISTS project_artifacts_project_created_idx ON project_artifacts(project_id, created_at DESC);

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
