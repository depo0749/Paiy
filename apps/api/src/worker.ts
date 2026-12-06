import { Worker, type Job } from 'bullmq';
import { connection } from './queue.js';
import { pool } from './db.js';

type TaskData = { taskId: string; projectId: string; payload: Record<string, unknown> };

const worker = new Worker<TaskData>('platform-tasks', async (job: Job<TaskData>) => {
  const { taskId } = job.data;
  await pool.query(
    "UPDATE tasks SET status = 'running', attempts = attempts + 1, updated_at = NOW() WHERE id = $1 AND status <> 'completed'",
    [taskId],
  );
  try {
    // The durable queue and lifecycle are implemented first. Studio-specific executors
    // (AI, build, Unity, Minecraft and game engines) plug into this dispatcher next.
    const output = { accepted: true, executor: 'not-configured', message: 'Görev kuyruğa alındı; stüdyo yürütücüsü henüz yapılandırılmadı.' };
    await pool.query(
      "UPDATE tasks SET status = 'blocked', result = $1, error = $2, updated_at = NOW() WHERE id = $3",
      [JSON.stringify(output), 'EXECUTOR_NOT_CONFIGURED', taskId],
    );
    return output;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown worker error';
    await pool.query("UPDATE tasks SET status = 'failed', error = $1, updated_at = NOW() WHERE id = $2", [message, taskId]);
    throw error;
  }
}, { connection, concurrency: 4, stalledInterval: 30_000, maxStalledCount: 2 });

worker.on('completed', (job) => console.log('Task processed:', job.id));
worker.on('failed', (job, error) => console.error('Task failed:', job?.id, error.message));
worker.on('error', (error) => console.error('Worker error:', error));

async function shutdown() {
  await worker.close();
  await connection.quit();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);