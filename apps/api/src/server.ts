import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from './config.js';
import { checkDatabase, pool } from './db.js';
import { connection, taskQueue } from './queue.js';

const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: config.CORS_ORIGIN.split(',').map((v) => v.trim()) }));
app.use(express.json({ limit: '1mb' }));

function authenticate(req: Request, res: Response, next: NextFunction) {
  const token = req.header('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token || token !== config.API_TOKEN) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Geçerli API erişim anahtarı gerekli.' });
    return;
  }
  next();
}

app.get('/health', async (_req, res) => {
  try {
    await Promise.all([checkDatabase(), connection.ping()]);
    res.json({ status: 'ok', services: { database: 'ok', redis: 'ok' } });
  } catch {
    res.status(503).json({ status: 'degraded', services: { database: 'unknown', redis: connection.status } });
  }
});

app.use('/api', authenticate);

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2_000).default(''),
  repositoryUrl: z.string().url().optional(),
});

app.get('/api/projects', async (_req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, name, description, repository_url AS "repositoryUrl", created_at AS "createdAt", updated_at AS "updatedAt" FROM projects ORDER BY updated_at DESC LIMIT 200',
    );
    res.json({ projects: result.rows });
  } catch (error) { next(error); }
});

app.post('/api/projects', async (req, res, next) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() }); return; }
  try {
    const { name, description, repositoryUrl } = parsed.data;
    const result = await pool.query(
      'INSERT INTO projects (id, name, description, repository_url) VALUES ($1, $2, $3, $4) RETURNING id, name, description, repository_url AS "repositoryUrl", created_at AS "createdAt"',
      [randomUUID(), name, description, repositoryUrl ?? null],
    );
    res.status(201).json({ project: result.rows[0] });
  } catch (error) { next(error); }
});

const createTaskSchema = z.object({
  projectId: z.string().uuid(),
  kind: z.enum(['ai', 'build', 'test', 'minecraft', 'unity', 'game']),
  payload: z.record(z.unknown()).default({}),
});

app.post('/api/tasks', async (req, res, next) => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() }); return; }
  try {
    const { projectId, kind, payload } = parsed.data;
    const project = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
    if (!project.rowCount) { res.status(404).json({ error: 'PROJECT_NOT_FOUND' }); return; }
    const id = randomUUID();
    await pool.query(
      'INSERT INTO tasks (id, project_id, kind, status, payload) VALUES ($1, $2, $3, $4, $5)',
      [id, projectId, kind, 'queued', JSON.stringify(payload)],
    );
    try {
      await taskQueue.add(kind, { taskId: id, projectId, payload }, { jobId: id });
    } catch (queueError) {
      await pool.query('UPDATE tasks SET status = $1, error = $2, updated_at = NOW() WHERE id = $3', ['queue_error', 'Queue submission failed', id]);
      throw queueError;
    }
    res.status(202).json({ task: { id, projectId, kind, status: 'queued' } });
  } catch (error) { next(error); }
});

app.get('/api/tasks/:id', async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, project_id AS "projectId", kind, status, payload, result, error, created_at AS "createdAt", updated_at AS "updatedAt" FROM tasks WHERE id = $1',
      [req.params.id],
    );
    if (!result.rowCount) { res.status(404).json({ error: 'TASK_NOT_FOUND' }); return; }
    res.json({ task: result.rows[0] });
  } catch (error) { next(error); }
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Sunucu işlemi tamamlayamadı.' });
});

await checkDatabase();
app.listen(config.PORT, '0.0.0.0', () => {
  console.log(`API listening on :${config.PORT}`);
});

async function shutdown() {
  await Promise.all([taskQueue.close(), connection.quit(), pool.end()]);
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);