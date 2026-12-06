import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { normalizeProjectPath } from './project-files.js';
import { createTar, type SandboxFile } from './sandbox-archive.js';

type Runtime = 'node' | 'python';
export type SandboxResult = {
  runtime: Runtime;
  entrypoint: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
};

const engine = config.SANDBOX_DOCKER_HOST.replace(/\/$/, '');
const apiPrefix = '/v1.45';
const images: Record<Runtime, string> = {
  node: 'node:22-alpine',
  python: 'python:3.12-alpine',
};
const outputLimit = 64 * 1024;
const workspaceLimit = 5 * 1024 * 1024;

async function request(path: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(engine + apiPrefix + path, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`SANDBOX_REQUEST_FAILED ${init.method ?? 'GET'} ${path}: ${detail}`);
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1000);
    throw new Error(`SANDBOX_ENGINE_${response.status}: ${detail}`);
  }
  return response;
}

async function ensureImage(image: string): Promise<void> {
  const check = await fetch(engine + apiPrefix + '/images/' + encodeURIComponent(image) + '/json', {
    signal: AbortSignal.timeout(10_000),
  });
  if (check.ok) return;
  if (check.status !== 404) throw new Error('SANDBOX_IMAGE_CHECK_FAILED');
  const params = new URLSearchParams({ fromImage: image });
  const pull = await request('/images/create?' + params.toString(), { method: 'POST' }, 180_000);
  await pull.text();
}

export async function executeSandbox(
  runtime: Runtime,
  files: SandboxFile[],
  entrypoint: string,
): Promise<SandboxResult> {
  if (runtime !== 'node' && runtime !== 'python') throw new Error('UNSUPPORTED_RUNTIME');
  const safeEntrypoint = normalizeProjectPath(entrypoint);
  if (!safeEntrypoint || (runtime === 'node' && !/\.(js|cjs|mjs)$/.test(safeEntrypoint)) ||
      (runtime === 'python' && !/\.py$/.test(safeEntrypoint))) {
    throw new Error('INVALID_PROJECT_ENTRYPOINT');
  }
  if (!Array.isArray(files) || files.length === 0 || files.length > 300) {
    throw new Error('PROJECT_WORKSPACE_EMPTY_OR_TOO_LARGE');
  }
  const seen = new Set<string>();
  let totalBytes = 0;
  for (const file of files) {
    const safePath = normalizeProjectPath(file.path);
    if (!safePath || safePath !== file.path || seen.has(safePath) ||
        typeof file.content !== 'string' || Buffer.byteLength(file.content, 'utf8') > 200 * 1024) {
      throw new Error('INVALID_PROJECT_WORKSPACE_FILE');
    }
    seen.add(safePath);
    totalBytes += Buffer.byteLength(file.content, 'utf8');
  }
  if (totalBytes > workspaceLimit || !seen.has(safeEntrypoint)) {
    throw new Error('PROJECT_WORKSPACE_LIMIT_OR_ENTRYPOINT_ERROR');
  }

  const image = images[runtime];
  await ensureImage(image);
  const executable = runtime === 'node' ? 'node' : 'python';
  const archive = createTar(files);
  const containerName = 'paiy-run-' + randomUUID();
  const startedAt = Date.now();

  const created = await request('/containers/create?name=' + containerName, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Image: image,
      User: '65534:65534',
      WorkingDir: '/workspace',
      Env: ['HOME=/tmp', 'PYTHONDONTWRITEBYTECODE=1'],
      Cmd: ['sh', '-lc', 'sleep 60'],
      Tty: true,
      AttachStdout: true,
      AttachStderr: true,
      OpenStdin: false,
      HostConfig: {
        NetworkMode: 'none',
        ReadonlyRootfs: false,
        Memory: 256 * 1024 * 1024,
        NanoCpus: 1_000_000_000,
        PidsLimit: 64,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
        Tmpfs: {
          '/tmp': 'rw,noexec,nosuid,nodev,size=16777216,mode=1777',
          '/workspace': 'rw,noexec,nosuid,nodev,size=12582912,mode=1777',
        },
        LogConfig: { Type: 'json-file', Config: { 'max-size': '1m', 'max-file': '1' } },
      },
      Labels: { 'com.paiy.managed': 'true', 'com.paiy.name': containerName },
    }),
  });
  const { Id } = await created.json() as { Id?: string };
  if (!Id) throw new Error('SANDBOX_CONTAINER_CREATE_FAILED');

  try {
    // Start first so Docker mounts the writable, size-limited tmpfs.
    // Upload into that live workspace, then launch code with a separate
    // unprivileged Docker Exec process. This avoids a race between archive
    // extraction and the container entrypoint.
    await request('/containers/' + Id + '/start', { method: 'POST' }, 10_000);
    await request('/containers/' + Id + '/archive?path=%2Fworkspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/x-tar', 'Content-Length': String(archive.byteLength) },
      body: new Uint8Array(archive),
    }, 30_000);
    const check = await request('/containers/' + Id + '/archive?path=' + encodeURIComponent('/workspace/' + safeEntrypoint), {
      method: 'GET',
    }, 10_000);
    await check.arrayBuffer();

    const execCreated = await request('/containers/' + Id + '/exec', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        AttachStdout: true,
        AttachStderr: true,
        Tty: true,
        Cmd: ['timeout', '-s', 'KILL', '20s', executable, '/workspace/' + safeEntrypoint],
      }),
    });
    const exec = await execCreated.json() as { Id?: string };
    if (!exec.Id) throw new Error('SANDBOX_EXEC_CREATE_FAILED');

    const execStarted = await request('/exec/' + exec.Id + '/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Detach: false, Tty: true }),
    }, 25_000);
    let output: string;
    try {
      output = (await execStarted.text()).slice(0, outputLimit);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error('SANDBOX_EXEC_OUTPUT_FAILED: ' + detail);
    }

    const execInfoResponse = await request('/exec/' + exec.Id + '/json', {}, 10_000);
    const execInfo = await execInfoResponse.json() as { ExitCode?: number | null; Running?: boolean };
    if (execInfo.Running) throw new Error('SANDBOX_EXEC_STILL_RUNNING');
    return {
      runtime,
      entrypoint: safeEntrypoint,
      exitCode: Number.isInteger(execInfo.ExitCode) ? Number(execInfo.ExitCode) : 1,
      stdout: output,
      stderr: '',
      durationMs: Date.now() - startedAt,
    };
  } finally {
    await fetch(engine + apiPrefix + '/containers/' + Id + '?force=true&v=true', { method: 'DELETE' }).catch(() => undefined);
  }
}
