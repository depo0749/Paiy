import { Router, type Request, type Response, type NextFunction } from 'express';
import { randomUUID, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { pool } from './db.js';
import { connection as redis } from './queue.js';
import { decryptSecret } from './secrets.js';
import { normalizeProjectPath } from './project-files.js';
import { config } from './config.js';

export const githubRouter = Router();

const githubHeaders = (token: string) => ({
  Authorization: 'Bearer ' + token,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'Content-Type': 'application/json',
});

async function githubRequest(token: string, path: string, init: RequestInit = {}): Promise<any> {
  if (!path.startsWith('/')) throw new Error('INVALID_GITHUB_API_PATH');
  const response = await fetch('https://api.github.com' + path, {
    ...init,
    headers: { ...githubHeaders(token), ...(init.headers ?? {}) },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  const raw = await response.text();
  let data: any = {};
  if (raw) {
    try { data = JSON.parse(raw); }
    catch { throw new Error('GITHUB_INVALID_JSON_RESPONSE'); }
  }
  if (!response.ok) {
    const message = typeof data.message === 'string' ? data.message : 'GitHub API request failed';
    throw new Error('GITHUB_API_' + response.status + ': ' + message.slice(0, 300));
  }
  return data;
}

async function accountForUser(accountId: string, userId: string) {
  const result = await pool.query(
    'SELECT id,login,encrypted_access_token,scopes FROM github_accounts WHERE id=$1 AND user_id=$2',
    [accountId, userId],
  );
  if (!result.rowCount) throw new Error('GITHUB_ACCOUNT_NOT_FOUND');
  return { ...result.rows[0], token: decryptSecret(result.rows[0].encrypted_access_token) as string };
}

async function githubRateLimit(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = res.locals.userId as string;
    const bucket = Math.floor(Date.now() / 60_000);
    const key = 'rate:github-api:' + userId + ':' + bucket;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 61);
    if (count > 30) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ error: 'GITHUB_RATE_LIMITED', message: 'Dakikada en fazla 30 GitHub API işlemi yapılabilir.' });
      return;
    }
    next();
  } catch (error) { next(error); }
}

const connectCookieOptions={httpOnly:true,secure:config.COOKIE_SECURE==='true',sameSite:'lax' as const,path:'/api/auth/github/callback',maxAge:10*60*1000};

githubRouter.get('/connect',githubRateLimit,async(req,res)=>{
  if(req.get('sec-fetch-site')==='cross-site'){res.status(403).json({error:'CROSS_SITE_GITHUB_CONNECT_REJECTED'});return;}
  const clientId=config.GITHUB_CLIENT_ID;
  const callback=config.GITHUB_CALLBACK_URL
  if(!clientId||!config.GITHUB_CLIENT_SECRET||!callback){res.status(503).json({error:'GITHUB_OAUTH_NOT_CONFIGURED'});return;}
  const state=randomBytes(32).toString('hex');
  await redis.set('oauth:github-connect:'+state,String(res.locals.userId),'EX',600);
  res.cookie('paiy_github_connect_state',state,connectCookieOptions);
  const query=new URLSearchParams({client_id:clientId,redirect_uri:callback,scope:'repo',state});
  res.redirect('https://github.com/login/oauth/authorize?'+query.toString());
});

const repoNameSchema = z.string().trim().regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/);
const importSchema = z.object({
  accountId: z.string().uuid(),
  repository: repoNameSchema,
  projectName: z.string().trim().min(1).max(120).optional(),
});
const pushSchema = z.object({
  message: z.string().trim().min(1).max(200).default('Update from DEV PLATFORM'),
});

function encodedBranchPath(branch: string): string {
  return branch.split('/').map((part) => encodeURIComponent(part)).join('/');
}

async function resolveBranch(token: string, owner: string, repo: string, branch: string) {
  const ref = await githubRequest(token, '/repos/' + owner + '/' + repo + '/git/ref/heads/' + encodedBranchPath(branch));
  const commitSha = ref.object?.sha;
  if (typeof commitSha !== 'string') throw new Error('GITHUB_BRANCH_COMMIT_NOT_FOUND');
  const commit = await githubRequest(token, '/repos/' + owner + '/' + repo + '/git/commits/' + commitSha);
  const treeSha = commit.tree?.sha;
  if (typeof treeSha !== 'string') throw new Error('GITHUB_BASE_TREE_NOT_FOUND');
  return { commitSha, treeSha };
}

async function getRepository(token: string, fullName: string) {
  const match = repoNameSchema.safeParse(fullName);
  if (!match.success) throw new Error('INVALID_REPOSITORY_NAME');
  const [owner, repo] = fullName.split('/');
  const data = await githubRequest(token, '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo));
  if (typeof data.full_name !== 'string' || data.full_name.toLowerCase() !== fullName.toLowerCase()) {
    throw new Error('GITHUB_REPOSITORY_NAME_MISMATCH');
  }
  return { data, owner: data.owner.login as string, repo: data.name as string };
}

function isTextBuffer(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false;
  try { new TextDecoder('utf-8', { fatal: true }).decode(buffer); return true; }
  catch { return false; }
}

githubRouter.get('/accounts', githubRateLimit, async (_req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id,github_id AS "githubId",login,avatar_url AS "avatarUrl",scopes,created_at AS "createdAt" FROM github_accounts WHERE user_id=$1 ORDER BY created_at DESC',
      [res.locals.userId],
    );
    res.json({ accounts: result.rows });
  } catch (error) { next(error); }
});

githubRouter.delete('/accounts/:id', githubRateLimit, async (req, res, next) => {
  try {
    const accountResult = await pool.query('SELECT encrypted_access_token FROM github_accounts WHERE id=$1 AND user_id=$2', [req.params.id, res.locals.userId]);
    if (!accountResult.rowCount) { res.status(404).json({ error: 'GITHUB_ACCOUNT_NOT_FOUND' }); return; }
    let remoteRevoked=false;
    if(config.GITHUB_CLIENT_ID&&config.GITHUB_CLIENT_SECRET){
      try{
        const basic=Buffer.from(config.GITHUB_CLIENT_ID+':'+config.GITHUB_CLIENT_SECRET).toString('base64');
        const revoke=await fetch('https://api.github.com/applications/'+encodeURIComponent(config.GITHUB_CLIENT_ID)+'/grant',{
          method:'DELETE',
          headers:{Authorization:'Basic '+basic,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},
          body:JSON.stringify({access_token:decryptSecret(accountResult.rows[0].encrypted_access_token)}),
          redirect:'error',signal:AbortSignal.timeout(15000),
        });
        remoteRevoked=revoke.ok||revoke.status===204;
      }catch{remoteRevoked=false;}
    }
    await pool.query('DELETE FROM github_accounts WHERE id=$1 AND user_id=$2', [req.params.id, res.locals.userId]);
    res.json({removed:true,remoteRevoked});
  } catch (error) { next(error); }
});

githubRouter.get('/repositories', githubRateLimit, async (req, res, next) => {
  try {
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : '';
    if (!z.string().uuid().safeParse(accountId).success) { res.status(400).json({ error: 'INVALID_ACCOUNT_ID' }); return; }
    const account = await accountForUser(accountId, res.locals.userId);
    const page = Math.max(1, Math.min(10, Number(req.query.page) || 1));
    const repos = await githubRequest(account.token, '/user/repos?per_page=100&page=' + page + '&sort=updated&affiliation=owner%2Ccollaborator%2Corganization_member');
    res.json({
      repositories: repos.map((repo: any) => ({
        id: repo.id,
        fullName: repo.full_name,
        name: repo.name,
        private: !!repo.private,
        defaultBranch: repo.default_branch,
        htmlUrl: repo.html_url,
        permissions: repo.permissions ? { push: !!repo.permissions.push, admin: !!repo.permissions.admin } : undefined,
      })),
      page,
      hasNextPage: repos.length === 100 && page < 10,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'GITHUB_REQUEST_FAILED';
    res.status(message === 'GITHUB_ACCOUNT_NOT_FOUND' ? 404 : 502).json({ error: message });
  }
});

githubRouter.post('/repositories/import', githubRateLimit, async (req, res, next) => {
  const parsed = importSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() }); return; }
  const client = await pool.connect();
  try {
    const account = await accountForUser(parsed.data.accountId, res.locals.userId);
    const { data: repository, owner, repo } = await getRepository(account.token, parsed.data.repository);
    
    const branch = String(repository.default_branch || 'main');
    const { commitSha, treeSha } = await resolveBranch(account.token, owner, repo, branch);
    const treeData = await githubRequest(account.token, '/repos/' + owner + '/' + repo + '/git/trees/' + treeSha + '?recursive=1');
    if (treeData.truncated) { res.status(413).json({ error: 'REPOSITORY_TREE_TOO_LARGE', message: 'Depo ağacı GitHub API sınırını aşıyor; daha küçük bir depoyu veya alt projeyi bağla.' }); return; }

    const blobs = (treeData.tree || []).filter((entry: any) =>
      entry.type === 'blob' && ['100644','100755'].includes(entry.mode) &&
      typeof entry.path === 'string' && typeof entry.sha === 'string' &&
      Number(entry.size) >= 0 && Number(entry.size) <= 200 * 1024 &&
      normalizeProjectPath(entry.path) === entry.path
    );
    if (blobs.length > 300) { res.status(413).json({ error: 'REPOSITORY_FILE_COUNT_LIMIT', message: 'İçe aktarma üst sınırı 300 metin dosyasıdır.' }); return; }

    const imported: Array<{ path: string; content: string }> = [];
    let totalBytes = 0;
    for (let offset = 0; offset < blobs.length; offset += 5) {
      const batch = await Promise.all(blobs.slice(offset, offset + 5).map(async (entry: any) => {
        const blob = await githubRequest(account.token, '/repos/' + owner + '/' + repo + '/git/blobs/' + entry.sha);
        if (blob.encoding !== 'base64' || typeof blob.content !== 'string') return null;
        const bytes = Buffer.from(blob.content.replace(/\s/g, ''), 'base64');
        if (!isTextBuffer(bytes)) return null;
        return { path: entry.path as string, content: bytes.toString('utf8'), size: bytes.length };
      }));
      for (const item of batch) {
        if (!item) continue;
        totalBytes += item.size;
        if (totalBytes > 5 * 1024 * 1024) { res.status(413).json({ error: 'REPOSITORY_STORAGE_LIMIT', message: 'İçe aktarılabilir metin dosyaları toplamı 5 MB sınırını aşıyor.' }); return; }
        imported.push({ path: item.path, content: item.content });
      }
    }

    await client.query('BEGIN');
    const projectId = randomUUID();
    await client.query(
      'INSERT INTO projects(id,owner_id,name,description,repository_url,github_account_id,github_owner,github_repo,github_branch,github_commit_sha) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [projectId,res.locals.userId,parsed.data.projectName || repository.name,repository.description || '',repository.html_url,account.id,owner,repo,branch,commitSha],
    );
    for (const file of imported) {
      const fileId = randomUUID();
      await client.query('INSERT INTO project_files(id,project_id,path,content) VALUES($1,$2,$3,$4)', [fileId,projectId,file.path,file.content]);
      await client.query(
        'INSERT INTO project_file_versions(id,file_id,revision,content,created_by) VALUES($1,$2,1,$3,$4)',
        [randomUUID(),fileId,file.content,res.locals.userId],
      );
    }
    await client.query('COMMIT');
    res.status(201).json({ project: { id: projectId, name: parsed.data.projectName || repository.name, repositoryUrl: repository.html_url, branch, commitSha }, importedFiles: imported.length, skippedFiles: blobs.length - imported.length });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    const message = error instanceof Error ? error.message : 'GITHUB_IMPORT_FAILED';
    const status = message === 'GITHUB_ACCOUNT_NOT_FOUND' ? 404 : message.startsWith('GITHUB_API_404') ? 404 : message.includes('PERMISSION') ? 403 : 502;
    res.status(status).json({ error: message });
  } finally { client.release(); }
});

githubRouter.post('/projects/:id/push', githubRateLimit, async (req, res, next) => {
  const parsed = pushSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() }); return; }
  try {
    const result = await pool.query(
      'SELECT p.id,p.github_owner,p.github_repo,p.github_branch,p.github_account_id,p.github_commit_sha,g.encrypted_access_token FROM projects p JOIN github_accounts g ON g.id=p.github_account_id WHERE p.id=$1 AND p.owner_id=$2',
      [req.params.id, res.locals.userId],
    );
    if (!result.rowCount) { res.status(409).json({ error: 'PROJECT_NOT_LINKED_TO_GITHUB' }); return; }
    const project = result.rows[0];
    const token = decryptSecret(project.encrypted_access_token);
    const owner = project.github_owner as string;
    const repo = project.github_repo as string;
    const branch = project.github_branch as string;
    const { data: repositoryInfo } = await getRepository(token, owner + '/' + repo);
    if (!repositoryInfo.permissions?.push) { res.status(403).json({ error: 'GITHUB_REPOSITORY_PUSH_PERMISSION_REQUIRED' }); return; }
    const { commitSha: parentSha, treeSha: baseTree } = await resolveBranch(token, owner, repo, branch);
    if (project.github_commit_sha && project.github_commit_sha !== parentSha) {
      res.status(409).json({
        error: 'GITHUB_REMOTE_BRANCH_CHANGED',
        expectedCommit: project.github_commit_sha,
        actualCommit: parentSha,
        message: 'GitHub branch, proje içe aktarıldıktan veya son push işleminden sonra değişmiş. Uzak değişiklikleri içe aktarıp karşılaştırmadan push yapılmadı.',
      });
      return;
    }
    const fileRows = await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 ORDER BY path LIMIT 300', [project.id]);
    if (!fileRows.rowCount) { res.status(400).json({ error: 'PROJECT_HAS_NO_FILES' }); return; }

    const entries: any[] = [];
    for (let offset = 0; offset < fileRows.rows.length; offset += 5) {
      const batch = await Promise.all(fileRows.rows.slice(offset, offset + 5).map(async (file: any) => {
        const blob = await githubRequest(token, '/repos/' + owner + '/' + repo + '/git/blobs', {
          method: 'POST',
          body: JSON.stringify({ content: file.content, encoding: 'utf-8' }),
        });
        return { path: file.path, mode: '100644', type: 'blob', sha: blob.sha };
      }));
      entries.push(...batch);
    }
    const tree = await githubRequest(token, '/repos/' + owner + '/' + repo + '/git/trees', {
      method: 'POST',
      body: JSON.stringify({ base_tree: baseTree, tree: entries }),
    });
    const commit = await githubRequest(token, '/repos/' + owner + '/' + repo + '/git/commits', {
      method: 'POST',
      body: JSON.stringify({ message: parsed.data.message, tree: tree.sha, parents: [parentSha] }),
    });
    await githubRequest(token, '/repos/' + owner + '/' + repo + '/git/refs/heads/' + encodedBranchPath(branch), {
      method: 'PATCH',
      body: JSON.stringify({ sha: commit.sha, force: false }),
    });
    await pool.query('UPDATE projects SET github_commit_sha=$1,updated_at=NOW() WHERE id=$2 AND owner_id=$3', [commit.sha,project.id,res.locals.userId]);
    res.json({ pushed: true, commitSha: commit.sha, branch, repository: owner + '/' + repo });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'GITHUB_PUSH_FAILED';
    const status = message === 'PROJECT_NOT_LINKED_TO_GITHUB' || message.startsWith('GITHUB_API_409') || message.startsWith('GITHUB_API_422') ? 409 : message === 'GITHUB_ACCOUNT_NOT_FOUND' ? 404 : message === 'GITHUB_REPOSITORY_PUSH_PERMISSION_REQUIRED' || message.startsWith('GITHUB_API_403') ? 403 : 502;
    res.status(status).json({ error: message });
  }
});
