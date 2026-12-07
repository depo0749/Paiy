import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type net from 'node:net';
import type { Duplex } from 'node:stream';
import jwt from 'jsonwebtoken';
import { WebSocketServer, type WebSocket } from 'ws';
import { config } from './config.js';
import { pool } from './db.js';
import { normalizeProjectPath } from './project-files.js';
import { createTar } from './sandbox-archive.js';
import { sandboxApiPrefix, sandboxEngine, sandboxEnsureImage, sandboxImages, sandboxRequest } from './sandbox.js';
import { isAllowedOrigin, openHijackedExec, parseCookies, parseTerminalMessage } from './terminal-protocol.js';

const SESSION_MS = 10 * 60_000;
const IDLE_MS = 2 * 60_000;
const MAX_PER_USER = 2;
const MAX_TOTAL = 10;
const OUTPUT_LIMIT_BYTES = 20 * 1024 * 1024;
const WORKSPACE_LIMIT = 5 * 1024 * 1024;
const perUser = new Map<string, number>();
let total = 0;

type Runtime = 'node' | 'python';
const send = (ws: WebSocket, value: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(value)); };

async function runSetupExec(containerId: string, cmd: string[]): Promise<void> {
  const created = await sandboxRequest('/containers/' + containerId + '/exec', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ User: '0:0', AttachStdout: true, AttachStderr: true, Tty: true, Cmd: cmd }),
  });
  const { Id } = await created.json() as { Id?: string };
  if (!Id) throw new Error('TERMINAL_SETUP_EXEC_FAILED');
  const started = await sandboxRequest('/exec/' + Id + '/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Detach: false, Tty: true }),
  }, 15_000);
  await started.text();
  const info = await (await sandboxRequest('/exec/' + Id + '/json', {}, 10_000)).json() as { ExitCode?: number | null; Running?: boolean };
  if (info.Running || info.ExitCode !== 0) throw new Error('TERMINAL_SETUP_EXEC_FAILED:' + String(info.ExitCode));
}

async function loadWorkspace(projectId: string) {
  const q = await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 ORDER BY path LIMIT 301', [projectId]);
  const files = q.rows as { path: string; content: string }[];
  if (files.length > 300) throw new Error('TERMINAL_WORKSPACE_TOO_LARGE');
  let bytes = 0;
  for (const f of files) {
    bytes += Buffer.byteLength(f.content, 'utf8');
    if (normalizeProjectPath(f.path) !== f.path || Buffer.byteLength(f.content, 'utf8') > 200 * 1024) throw new Error('TERMINAL_INVALID_WORKSPACE_FILE');
  }
  if (bytes > WORKSPACE_LIMIT) throw new Error('TERMINAL_WORKSPACE_TOO_LARGE');
  return files;
}

async function startSession(ws: WebSocket, userId: string, projectId: string, runtime: Runtime) {
  const owned = await pool.query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2', [projectId, userId]);
  if (!owned.rowCount) { send(ws, { t: 'e', m: 'Proje bulunamadı.' }); ws.close(4404); return; }
  if (total >= MAX_TOTAL || (perUser.get(userId) ?? 0) >= MAX_PER_USER) {
    send(ws, { t: 'e', m: 'Açık terminal sınırına ulaşıldı. Başka bir terminali kapatıp tekrar dene.' }); ws.close(4429); return;
  }
  total++; perUser.set(userId, (perUser.get(userId) ?? 0) + 1);

  let containerId = ''; let stream: net.Socket | null = null; let closed = false;
  const timers: NodeJS.Timeout[] = [];
  const cleanup = async () => {
    if (closed) return; closed = true;
    timers.forEach(clearTimeout);
    stream?.destroy();
    total--; const n = (perUser.get(userId) ?? 1) - 1; if (n <= 0) perUser.delete(userId); else perUser.set(userId, n);
    if (containerId) await fetch(sandboxEngine + sandboxApiPrefix + '/containers/' + containerId + '?force=true&v=true', { method: 'DELETE' }).catch(() => undefined);
    if (ws.readyState === ws.OPEN) ws.close();
  };
  ws.on('close', () => { void cleanup(); });
  ws.on('error', () => { void cleanup(); });

  try {
    send(ws, { t: 's', m: 'Terminal hazırlanıyor…' });
    const files = await loadWorkspace(projectId);
    const image = sandboxImages[runtime];
    await sandboxEnsureImage(image);
    const name = 'paiy-term-' + randomUUID();
    const created = await sandboxRequest('/containers/create?name=' + name, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Image: image, User: '0:0', WorkingDir: '/workspace',
        Env: ['HOME=/tmp', 'TMPDIR=/tmp', 'PYTHONDONTWRITEBYTECODE=1'],
        Cmd: ['sh', '-c', 'sleep ' + Math.ceil(SESSION_MS / 1000 + 30)],
        Tty: true, OpenStdin: false,
        HostConfig: {
          NetworkMode: 'none', AutoRemove: true, Memory: 256 * 1024 * 1024, NanoCpus: 1_000_000_000, PidsLimit: 64,
          CapDrop: ['ALL'], SecurityOpt: ['no-new-privileges:true'],
          Tmpfs: { '/tmp': 'rw,noexec,nosuid,nodev,size=16777216,mode=1777', '/var/tmp': 'rw,noexec,nosuid,nodev,size=8388608,mode=1777' },
          ShmSize: 8 * 1024 * 1024,
          LogConfig: { Type: 'json-file', Config: { 'max-size': '1m', 'max-file': '1' } },
        },
        Labels: { 'com.paiy.managed': 'true', 'com.paiy.name': name, 'com.paiy.kind': 'terminal' },
      }),
    });
    containerId = ((await created.json()) as { Id?: string }).Id ?? '';
    if (!containerId) throw new Error('TERMINAL_CONTAINER_CREATE_FAILED');
    if (closed) { await cleanup(); return; }
    await sandboxRequest('/containers/' + containerId + '/start', { method: 'POST' }, 10_000);
    if (files.length) {
      const archive = createTar(files);
      await sandboxRequest('/containers/' + containerId + '/archive?path=%2Fworkspace', {
        method: 'PUT', headers: { 'Content-Type': 'application/x-tar', 'Content-Length': String(archive.byteLength) }, body: new Uint8Array(archive),
      }, 30_000);
    }
    await runSetupExec(containerId, ['sh', '-lc', 'mkdir -p /tmp/paiy-workspace && cp -R /workspace/. /tmp/paiy-workspace/ 2>/dev/null; chmod -R a+rwX /tmp/paiy-workspace']);

    const execCreated = await sandboxRequest('/containers/' + containerId + '/exec', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        User: '65534:65534', WorkingDir: '/tmp/paiy-workspace',
        Env: ['HOME=/tmp', 'TERM=xterm-256color', 'PS1=paiy:\\w$ ', 'PYTHONDONTWRITEBYTECODE=1'],
        AttachStdin: true, AttachStdout: true, AttachStderr: true, Tty: true, Cmd: ['sh'],
      }),
    });
    const execId = ((await execCreated.json()) as { Id?: string }).Id;
    if (!execId) throw new Error('TERMINAL_EXEC_CREATE_FAILED');
    if (closed) { await cleanup(); return; }
    stream = await openHijackedExec(sandboxEngine, sandboxApiPrefix + '/exec/' + execId + '/start', { Detach: false, Tty: true });
    if (closed) { await cleanup(); return; }

    let outBytes = 0; let lastInput = Date.now();
    stream.on('data', (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > OUTPUT_LIMIT_BYTES) { send(ws, { t: 'e', m: 'Çıktı sınırı aşıldı; terminal kapatıldı.' }); void cleanup(); return; }
      if (ws.readyState === ws.OPEN) ws.send(chunk, { binary: true });
    });
    stream.on('close', () => { send(ws, { t: 'x', m: 'Terminal oturumu sona erdi.' }); void cleanup(); });
    stream.on('error', () => { void cleanup(); });
    stream.resume();

    ws.on('message', (raw, isBinary) => {
      if (isBinary || !stream) return;
      const msg = parseTerminalMessage(raw.toString());
      if (!msg) return;
      lastInput = Date.now();
      if (msg.type === 'input') stream.write(msg.data);
      else void sandboxRequest('/exec/' + execId + '/resize?h=' + msg.rows + '&w=' + msg.cols, { method: 'POST' }, 5_000).catch(() => undefined);
    });
    timers.push(setTimeout(() => { send(ws, { t: 'x', m: 'Oturum süresi (10 dk) doldu.' }); void cleanup(); }, SESSION_MS));
    const idleCheck = setInterval(() => {
      if (Date.now() - lastInput > IDLE_MS) { send(ws, { t: 'x', m: 'Hareketsizlik nedeniyle oturum kapatıldı.' }); void cleanup(); }
    }, 15_000);
    timers.push(idleCheck as unknown as NodeJS.Timeout);
    send(ws, { t: 'ready', m: 'Hazır · ağ kapalı · 256 MB · 10 dk · proje dosyalarının geçici kopyası' });
  } catch (error) {
    console.error('Terminal session failed:', error instanceof Error ? error.message : error);
    send(ws, { t: 'e', m: 'Terminal başlatılamadı. Sandbox motoru erişilebilir mi kontrol et.' });
    await cleanup();
  }
}

export function attachTerminalServer(server: Server, allowedOrigins: Set<string>) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 });
  const reject = (socket: Duplex, code: number, text: string) => { socket.write('HTTP/1.1 ' + code + ' ' + text + '\r\nConnection: close\r\n\r\n'); socket.destroy(); };
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws/terminal') { socket.destroy(); return; }
    if (!isAllowedOrigin(req.headers.origin, allowedOrigins)) { reject(socket, 403, 'Forbidden'); return; }
    let userId = '';
    try {
      const token = parseCookies(req.headers.cookie).paiy_session;
      const payload = jwt.verify(token ?? '', config.JWT_SECRET, { issuer: 'paiy-api' }) as jwt.JwtPayload;
      if (!payload.sub) throw new Error('no sub');
      userId = String(payload.sub);
    } catch { reject(socket, 401, 'Unauthorized'); return; }
    const projectId = url.searchParams.get('projectId') ?? '';
    const runtime = url.searchParams.get('runtime');
    if (!/^[0-9a-f-]{36}$/i.test(projectId) || (runtime !== 'node' && runtime !== 'python')) { reject(socket, 400, 'Bad Request'); return; }
    wss.handleUpgrade(req, socket, head, (ws) => { void startSession(ws, userId, projectId, runtime); });
  });
}
