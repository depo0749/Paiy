import { Worker, type Job } from 'bullmq';
import { connection } from './queue.js';
import { pool } from './db.js';
import { executeAI, type AIMessage } from './ai.js';

type TaskData = { taskId: string; projectId: string; payload: Record<string, unknown> };
const worker = new Worker<TaskData>('platform-tasks', async (job: Job<TaskData>) => {
  const { taskId, projectId, payload } = job.data;
  const task = await pool.query(
    'SELECT t.id,t.kind,t.status,p.owner_id FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=$1 AND t.project_id=$2',
    [taskId, projectId],
  );
  if (!task.rowCount) throw new Error('TASK_NOT_FOUND');
  if (task.rows[0].status === 'completed') return task.rows[0].result ?? { alreadyCompleted: true };
  await pool.query(
    "UPDATE tasks SET status='running',attempts=attempts+1,error=NULL,updated_at=NOW() WHERE id=$1",
    [taskId],
  );
  try {
    let output: unknown;
    if (task.rows[0].kind === 'ai') {
      const connectionId = typeof payload.connectionId === 'string' ? payload.connectionId : '';
      const rawMessages = Array.isArray(payload.messages) ? payload.messages : [];
      if (!connectionId || rawMessages.length < 1 || rawMessages.length > 40) {
        throw new Error('AI_TASK_REQUIRES_CONNECTION_AND_MESSAGES');
      }
      const messages = rawMessages.map((item) => {
        if (!item || typeof item !== 'object') throw new Error('INVALID_AI_MESSAGE');
        const m = item as Record<string, unknown>;
        if (!['system','user','assistant'].includes(String(m.role)) || typeof m.content !== 'string' || !m.content.length || m.content.length > 30000) throw new Error('INVALID_AI_MESSAGE');
        return { role: m.role, content: m.content } as AIMessage;
      });
      output = await executeAI(connectionId, task.rows[0].owner_id, messages);
    } else {
      throw new Error('EXECUTOR_NOT_CONFIGURED:' + task.rows[0].kind);
    }
    await pool.query("UPDATE tasks SET status='completed',result=$1,error=NULL,updated_at=NOW() WHERE id=$2", [JSON.stringify(output), taskId]);
    return output;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown worker error';
    const terminal = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await pool.query(
      "UPDATE tasks SET status=$1,error=$2,updated_at=NOW() WHERE id=$3",
      [terminal ? 'failed' : 'queued', message.slice(0, 2000), taskId],
    );
    throw error;
  }
}, { connection, concurrency: 4, stalledInterval: 30_000, maxStalledCount: 2 });

worker.on('completed', (job) => console.log('Task processed:', job.id));
worker.on('failed', (job, error) => console.error('Task failed:', job?.id, error.message));
worker.on('error', (error) => console.error('Worker error:', error));
async function shutdown() { await worker.close(); await connection.quit(); process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
