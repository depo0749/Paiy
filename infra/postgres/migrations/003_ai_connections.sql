CREATE TABLE IF NOT EXISTS ai_connections (
 id UUID PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 provider VARCHAR(32) NOT NULL CHECK(provider IN ('openai','anthropic','google','openai-compatible')),
 label VARCHAR(80) NOT NULL,
 model VARCHAR(160) NOT NULL,
 base_url TEXT NOT NULL,
 encrypted_api_key TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ai_connections_user_created_idx ON ai_connections(user_id,created_at DESC);
