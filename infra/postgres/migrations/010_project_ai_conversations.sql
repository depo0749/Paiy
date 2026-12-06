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
