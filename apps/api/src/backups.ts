import { randomUUID } from 'node:crypto';

type Queryable = { query: (text: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }> };
export type BackupReason = 'manual' | 'before_approval' | 'before_restore';
export const MAX_BACKUPS_PER_PROJECT = 30;
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

export async function createProjectBackup(db: Queryable, projectId: string, userId: string, reason: BackupReason, label = '') {
  const files = await db.query('SELECT path,content FROM project_files WHERE project_id=$1 ORDER BY path', [projectId]);
  const snapshot = files.rows.map((f: { path: string; content: string }) => ({ path: f.path, content: f.content }));
  const totalBytes = snapshot.reduce((n, f) => n + Buffer.byteLength(f.content, 'utf8'), 0);
  if (totalBytes > MAX_BACKUP_BYTES) throw new Error('BACKUP_TOO_LARGE');
  const id = randomUUID();
  const saved = await db.query(
    'INSERT INTO project_backups(id,project_id,created_by,reason,label,file_count,total_bytes,files) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING created_at AS "createdAt"',
    [id, projectId, userId, reason, label.slice(0, 120), snapshot.length, totalBytes, JSON.stringify(snapshot)],
  );
  await db.query(
    'DELETE FROM project_backups WHERE project_id=$1 AND id NOT IN (SELECT id FROM project_backups WHERE project_id=$1 ORDER BY created_at DESC LIMIT $2)',
    [projectId, MAX_BACKUPS_PER_PROJECT],
  );
  return { id, projectId, reason, label, fileCount: snapshot.length, totalBytes, createdAt: saved.rows[0].createdAt as string };
}

/** Files in a snapshot that differ from (or are missing in) the current project. Never deletes files. */
export function diffSnapshot(snapshot: { path: string; content: string }[], current: Map<string, string>) {
  return snapshot.filter((f) => current.get(f.path) !== f.content);
}
