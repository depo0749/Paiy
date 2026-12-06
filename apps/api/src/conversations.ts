import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;
export type ConversationRole = 'user' | 'assistant';

export async function ensureProjectConversation(db: Queryable, projectId: string): Promise<string> {
  const conversation = await db.query(
    'INSERT INTO ai_conversations(id,project_id) VALUES($1,$2) ON CONFLICT(project_id) DO UPDATE SET updated_at=NOW() RETURNING id',
    [randomUUID(), projectId],
  );
  return conversation.rows[0].id as string;
}

export async function appendConversationMessage(
  db: Queryable,
  input: {
    projectId: string;
    role: ConversationRole;
    content: string;
    taskId?: string | null;
    connectionId?: string | null;
  },
): Promise<{ id: string; conversationId: string; role: ConversationRole; content: string; createdAt: Date }> {
  const conversationId = await ensureProjectConversation(db, input.projectId);
  const result = await db.query(
    `INSERT INTO ai_conversation_messages(id,conversation_id,role,content,task_id,connection_id)
     VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT(task_id,role) DO UPDATE
       SET content=EXCLUDED.content,connection_id=EXCLUDED.connection_id,created_at=NOW()
     RETURNING id,conversation_id AS "conversationId",role,content,created_at AS "createdAt"`,
    [randomUUID(), conversationId, input.role, input.content.slice(0, 30_000), input.taskId ?? null, input.connectionId ?? null],
  );
  return result.rows[0] as { id: string; conversationId: string; role: ConversationRole; content: string; createdAt: Date };
}
