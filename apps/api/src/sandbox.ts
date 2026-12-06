import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { normalizeProjectPath } from './project-files.js';

type Runtime = 'node' | 'python';
export type SandboxFile = { path: string; content: string };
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
  const response = await fetch(engine + apiPrefix + path, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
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

function writeOctal(header: Buffer, offset: number, length: number, value: number): void {
  const encoded = value.toString(8).padStart(length - 1, '0') + '\0';
  header.write(encoded, offset, length, 'ascii');
}

function createTar(files: SandboxFile[]): Buffer {
  const blocks: Buffer[] = [];
  for (const file of files) {
    const content = Buffer.from(file.content, 'utf8');
    let name = file.path;
    let prefix = '';
    if (Buffer.byteLength(name, 'utf8') > 100) {
      const splitAt = name.lastIndexOf('/');
      if (splitAt < 1 || Buffer.byteLength(name.slice(splitAt + 1), 'utf8') > 100 ||
          Buffer.byteLength(name.slice(0, splitAt), 'utf8') > 155) {
        throw new Error('PROJECT_FILE_PATH_TOO_LONG_FOR_SANDBOX');
      }
      prefix = name.slice(0, splitAt);
      name = name.slice(splitAt + 1);
    }

    const header = Buffer.alloc(512);
    header.write(name, 0, 100, 'ascii');
    writeOctal(header, 100, 8, 0o644);
    writeOctal(header, 108, 8, 65534);
    writeOctal(header, 116, 8, 65534);
    writeOctal(header, 124, 12, content.length);
    writeOctal(header, 136, 12, 0);
    header.fill(0x20, 148, 156);
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    header.write('paiy', 265, 4, 'ascii');
    header.write('paiy', 297, 4, 'ascii');
    if (prefix) header.write(prefix, 345, 155, 'ascii');
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    blocks.push(header, content);
    const remainder = content.length % 512;
    if (remainder) blocks.push(Buffer.alloc(512 - remainder));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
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
  const archive = createTar(files);
  const executable = runtime === 'node' ? 'node' : 'python';
  const containerName = 'paiy-run-' + randomUUID();
  const startedAt = Date.now();

  const created = await request('/containers/create?name=' + containerName, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Image: image,
      User: '65534:65534',
      WorkingDir: '/workspace',
      Env: ['PAIY_ENTRYPOINT=/workspace/' + safeEntrypoint, 'HOME=/tmp', 'PYTHONDONTWRITEBYTECODE=1'],
      Cmd: ['sh', '-lc', `timeout -s KILL 20s ${executable} "$PAIY_ENTRYPOINT"`],
      Tty: true,
      AttachStdout: true,
      AttachStderr: true,
      OpenStdin: false,
      HostConfig: {
        NetworkMode: 'none',
        ReadonlyRootfs: true,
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
    await request('/containers/' + Id + '/archive?path=%2Fworkspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/x-tar' },
      body: new Uint8Array(archive),
    }, 30_000);
    await request('/containers/' + Id + '/start', { method: 'POST' }, 10_000);
    let waitResponse: Response;
    try {
      waitResponse = await request('/containers/' + Id + '/wait?condition=not-running', { method: 'POST' }, 30_000);
    } catch (error) {
      await fetch(engine + apiPrefix + '/containers/' + Id + '/kill?signal=KILL', { method: 'POST' }).catch(() => undefined);
      throw error;
    }
    const wait = await waitResponse.json() as { StatusCode?: number };
    const logsResponse = await request('/containers/' + Id + '/logs?stdout=1&stderr=1', {}, 10_000);
    const output = (await logsResponse.text()).slice(0, outputLimit);
    return {
      runtime,
      entrypoint: safeEntrypoint,
      exitCode: Number.isInteger(wait.StatusCode) ? Number(wait.StatusCode) : 1,
      stdout: output,
      stderr: '',
      durationMs: Date.now() - startedAt,
    };
  } finally {
    await fetch(engine + apiPrefix + '/containers/' + Id + '?force=true&v=true', { method: 'DELETE' }).catch(() => undefined);
  }
}
