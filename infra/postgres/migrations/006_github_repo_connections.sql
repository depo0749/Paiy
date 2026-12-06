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
