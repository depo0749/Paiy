import { createHash, randomUUID } from 'node:crypto';
import { config } from './config.js';
import { createTar, type SandboxArchiveFile } from './sandbox-archive.js';
import { FABRIC_PROFILE } from './minecraft-fabric.js';

const engine = config.SANDBOX_DOCKER_HOST.replace(/\/$/, '');
const apiPrefix = '/v1.45';
const outputLimit = 160 * 1024;
const artifactLimit = 25 * 1024 * 1024;

export type FabricBuildResult = {
  exitCode: number;
  output: string;
  durationMs: number;
  fileName?: string;
  artifact?: Buffer;
  sha256?: string;
};

async function request(path: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(engine + apiPrefix + path, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error('FABRIC_BUILD_ENGINE_REQUEST_FAILED ' + (init.method ?? 'GET') + ' ' + path + ': ' + detail);
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1200);
    throw new Error('FABRIC_BUILD_ENGINE_' + response.status + ': ' + detail);
  }
  return response;
}

async function ensureImage(image: string): Promise<void> {
  const check = await fetch(engine + apiPrefix + '/images/' + encodeURIComponent(image) + '/json', {
    signal: AbortSignal.timeout(15_000),
  });
  if (check.ok) return;
  if (check.status !== 404) throw new Error('FABRIC_BUILD_IMAGE_CHECK_FAILED');
  const params = new URLSearchParams({ fromImage: image });
  const pull = await request('/images/create?' + params.toString(), { method: 'POST' }, 600_000);
  await pull.text();
}

function readOctal(buffer: Buffer, start: number, length: number): number {
  const raw = buffer.toString('ascii', start, start + length).replace(/\0.*$/, '').trim();
  if (!raw) return 0;
  const value = Number.parseInt(raw, 8);
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function readTarFiles(archive: Buffer): Array<{ path: string; content: Buffer }> {
  const files: Array<{ path: string; content: Buffer }> = [];
  let offset = 0;
  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = header.toString('utf8', 0, 100).replace(/\0.*$/, '');
    const prefix = header.toString('utf8', 345, 500).replace(/\0.*$/, '');
    const path = prefix ? prefix + '/' + name : name;
    const size = readOctal(header, 124, 12);
    if (size > artifactLimit || offset + 512 + size > archive.length) throw new Error('FABRIC_BUILD_INVALID_ARTIFACT_ARCHIVE');
    const type = header.toString('ascii', 156, 157);
    if (type === '0' || type === '\0') {
      files.push({ path, content: Buffer.from(archive.subarray(offset + 512, offset + 512 + size)) });
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

export async function executeFabricModBuild(files: SandboxArchiveFile[]): Promise<FabricBuildResult> {
  if (!Array.isArray(files) || files.length === 0 || files.length > 300) throw new Error('FABRIC_BUILD_WORKSPACE_EMPTY_OR_TOO_LARGE');
  let workspaceBytes = 0;
  const seen = new Set<string>();
  for (const file of files) {
    if (typeof file.path !== 'string' || (typeof file.content !== 'string' && !Buffer.isBuffer(file.content)) ||
        !file.path || file.path.startsWith('/') || file.path.includes('..') ||
        seen.has(file.path) || (Buffer.isBuffer(file.content) ? file.content.length : Buffer.byteLength(file.content, 'utf8')) > 200 * 1024) {
      throw new Error('FABRIC_BUILD_INVALID_WORKSPACE_FILE');
    }
    seen.add(file.path);
    workspaceBytes += Buffer.isBuffer(file.content) ? file.content.length : Buffer.byteLength(file.content, 'utf8');
  }
  if (workspaceBytes > 5 * 1024 * 1024) throw new Error('FABRIC_BUILD_WORKSPACE_QUOTA_EXCEEDED');

  const image = FABRIC_PROFILE.gradleImage;
  await ensureImage(image);
  const archive = createTar(files);
  const containerName = 'paiy-fabric-build-' + randomUUID();
  const startedAt = Date.now();
  const created = await request('/containers/create?name=' + containerName, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Image: image,
      User: '65534:65534',
      WorkingDir: '/workspace',
      Entrypoint: ['/bin/sh', '-lc'],
      Cmd: ['sleep 900'],
      Env: ['HOME=/tmp/paiy-home', 'GRADLE_USER_HOME=/tmp/paiy-gradle-home', 'CI=true'],
      Tty: true,
      AttachStdout: true,
      AttachStderr: true,
      OpenStdin: false,
      HostConfig: {
        // This image has a network only to resolve the pinned Gradle/Fabric build toolchain.
        // User Gradle scripts, init scripts, buildSrc and annotation processors are not copied in.
        NetworkMode: 'bridge',
        ReadonlyRootfs: false,
        Memory: 1536 * 1024 * 1024,
        NanoCpus: 2_000_000_000,
        PidsLimit: 256,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
        ShmSize: 16 * 1024 * 1024,
        LogConfig: { Type: 'json-file', Config: { 'max-size': '4m', 'max-file': '1' } },
      },
      Labels: {
        'com.paiy.managed': 'true',
        'com.paiy.kind': 'fabric-build',
        'com.paiy.name': containerName,
      },
    }),
  }, 30_000);
  const { Id } = await created.json() as { Id?: string };
  if (!Id) throw new Error('FABRIC_BUILD_CONTAINER_CREATE_FAILED');

  try {
    await request('/containers/' + Id + '/start', { method: 'POST' }, 15_000);
    await request('/containers/' + Id + '/archive?path=%2Fworkspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/x-tar', 'Content-Length': String(archive.byteLength) },
      body: new Uint8Array(archive),
    }, 30_000);

    const prepareCreated = await request('/containers/' + Id + '/exec', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        User: '65534:65534',
        WorkingDir: '/workspace',
        AttachStdout: true,
        AttachStderr: true,
        Tty: true,
        Cmd: [
          '/bin/sh', '-lc',
          'mkdir -p /tmp/paiy-workspace /tmp/paiy-home /tmp/paiy-gradle-home && ' +
          'cp -R /workspace/. /tmp/paiy-workspace/ && ' +
          'chmod -R u+rwX /tmp/paiy-workspace && ' +
          'chmod 700 /tmp/paiy-home /tmp/paiy-gradle-home',
        ],
      }),
    });
    const prepare = await prepareCreated.json() as { Id?: string };
    if (!prepare.Id) throw new Error('FABRIC_BUILD_WORKSPACE_PREPARE_CREATE_FAILED');
    const prepareStarted = await request('/exec/' + prepare.Id + '/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Detach: false, Tty: true }),
    }, 30_000);
    const prepareOutput = (await prepareStarted.text()).slice(0, 2000);
    const prepareInfo = await (await request('/exec/' + prepare.Id + '/json', {}, 15_000)).json() as { ExitCode?: number | null; Running?: boolean };
    if (prepareInfo.Running || prepareInfo.ExitCode !== 0) {
      throw new Error('FABRIC_BUILD_WORKSPACE_PREPARE_FAILED:' + String(prepareInfo.ExitCode) + ':' + prepareOutput);
    }

    const buildCreated = await request('/containers/' + Id + '/exec', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        User: '65534:65534',
        WorkingDir: '/tmp/paiy-workspace',
        Env: [
          'HOME=/tmp/paiy-home',
          'GRADLE_USER_HOME=/tmp/paiy-gradle-home',
          'CI=true',
          'JAVA_TOOL_OPTIONS=-Xmx1024m -XX:MaxMetaspaceSize=512m',
        ],
        AttachStdout: true,
        AttachStderr: true,
        Tty: true,
        Cmd: ['/bin/sh', '-lc', 'gradle --no-daemon --max-workers=1 --console=plain --stacktrace build'],
      }),
    });
    const buildExec = await buildCreated.json() as { Id?: string };
    if (!buildExec.Id) throw new Error('FABRIC_BUILD_EXEC_CREATE_FAILED');

    const buildStarted = await request('/exec/' + buildExec.Id + '/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Detach: false, Tty: true }),
    }, 900_000);
    const output = (await buildStarted.text()).slice(0, outputLimit);
    const buildInfo = await (await request('/exec/' + buildExec.Id + '/json', {}, 15_000)).json() as { ExitCode?: number | null; Running?: boolean };
    if (buildInfo.Running) throw new Error('FABRIC_BUILD_STILL_RUNNING');

    const exitCode = Number.isInteger(buildInfo.ExitCode) ? Number(buildInfo.ExitCode) : 1;
    if (exitCode !== 0) return { exitCode, output, durationMs: Date.now() - startedAt };

    const artifactResponse = await request('/containers/' + Id + '/archive?path=' + encodeURIComponent('/tmp/paiy-workspace/build/libs'), {}, 30_000);
    const artifactTar = Buffer.from(await artifactResponse.arrayBuffer());
    const jarFiles = readTarFiles(artifactTar)
      .filter((file) => file.path.endsWith('.jar') && !file.path.endsWith('-sources.jar') && !file.path.endsWith('-dev.jar'))
      .sort((a, b) => a.path.localeCompare(b.path));
    if (!jarFiles.length) throw new Error('FABRIC_BUILD_ARTIFACT_NOT_FOUND');
    const selected = jarFiles[0];
    if (selected.content.length < 4 || selected.content.length > artifactLimit ||
        selected.content[0] !== 0x50 || selected.content[1] !== 0x4b ||
        selected.content[2] !== 0x03 || selected.content[3] !== 0x04) {
      throw new Error('FABRIC_BUILD_ARTIFACT_INVALID_JAR');
    }
    const fileName = selected.path.split('/').pop() || 'fabric-mod.jar';
    return {
      exitCode,
      output,
      durationMs: Date.now() - startedAt,
      fileName,
      artifact: selected.content,
      sha256: createHash('sha256').update(selected.content).digest('hex'),
    };
  } finally {
    await fetch(engine + apiPrefix + '/containers/' + Id + '?force=true&v=true', { method: 'DELETE' }).catch(() => undefined);
  }
}
