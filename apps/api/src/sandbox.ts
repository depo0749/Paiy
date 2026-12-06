import { randomUUID } from 'node:crypto';
import { config } from './config.js';

type Runtime = 'node' | 'python';
export type SandboxResult = {
  runtime: Runtime;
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

export async function executeSandbox(runtime: Runtime, code: string): Promise<SandboxResult> {
  if (!['node', 'python'].includes(runtime)) throw new Error('UNSUPPORTED_RUNTIME');
  if (typeof code !== 'string' || code.length === 0 || Buffer.byteLength(code, 'utf8') > 32 * 1024) {
    throw new Error('CODE_SIZE_LIMIT_EXCEEDED');
  }

  const image = images[runtime];
  await ensureImage(image);
  const encoded = Buffer.from(code, 'utf8').toString('base64');
  const file = runtime === 'node' ? 'main.js' : 'main.py';
  const executable = runtime === 'node' ? 'node' : 'python';
  const containerName = 'paiy-run-' + randomUUID();
  const startedAt = Date.now();

  const created = await request('/containers/create?name=' + containerName, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Image: image,
      User: '65534:65534',
      WorkingDir: '/tmp',
      Env: ['PAIY_CODE=' + encoded, 'HOME=/tmp', 'PYTHONDONTWRITEBYTECODE=1'],
      Cmd: ['sh', '-lc', `printf '%s' "$PAIY_CODE" | base64 -d > /tmp/${file} && timeout -s KILL 20s ${executable} /tmp/${file}`],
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
        },
        LogConfig: { Type: 'json-file', Config: { 'max-size': '1m', 'max-file': '1' } },
      },
      Labels: { 'com.paiy.managed': 'true', 'com.paiy.name': containerName },
    }),
  });
  const { Id } = await created.json() as { Id?: string };
  if (!Id) throw new Error('SANDBOX_CONTAINER_CREATE_FAILED');

  try {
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
      exitCode: Number.isInteger(wait.StatusCode) ? Number(wait.StatusCode) : 1,
      stdout: output,
      stderr: '',
      durationMs: Date.now() - startedAt,
    };
  } finally {
    await fetch(engine + apiPrefix + '/containers/' + Id + '?force=true&v=true', { method: 'DELETE' }).catch(() => undefined);
  }
}
