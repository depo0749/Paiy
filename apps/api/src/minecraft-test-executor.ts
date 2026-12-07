import { createHash, randomUUID } from 'node:crypto';
import { config } from './config.js';
import { createTar } from './sandbox-archive.js';
import { normalizeProjectPath } from './project-files.js';
import { FABRIC_PROFILE } from './minecraft-fabric.js';
import { summarizeMinecraftServerTest, type MinecraftServerTestReport } from './minecraft-test-report.js';

const apiPrefix = '/v1.45';
const serverImage = FABRIC_PROFILE.gradleImage;
const clientPackage = '@wp2508/mineflayer@4.42.10';
const serverReadyTimeoutMs = 8 * 60_000;
const clientInstallTimeoutMs = 6 * 60_000;
const clientConnectTimeoutMs = 90_000;
const outputLimit = 120 * 1024;

export type MinecraftMapTestInput = {
  folder: string;
  functionId: string;
  files: Array<{ path: string; content: string }>;
  probe: { x: number; y: number; z: number; block: string };
};
export type MinecraftServerTestInput = {
  taskId: string;
  modId?: string;
  modJar?: Buffer;
  datapack?: MinecraftMapTestInput;
  eulaAccepted: boolean;
};

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isSafeModId(value: string): boolean {
  return /^[a-z][a-z0-9_]{0,63}$/.test(value);
}

function offlinePlayerUuid(username: string): string {
  const bytes = createHash('md5').update('OfflinePlayer:' + username).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x30;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
}

function assertJar(bytes: Buffer, label: string, maximumBytes: number): void {
  if (bytes.length < 4 || bytes.length > maximumBytes ||
      bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    throw new Error('MINECRAFT_TEST_INVALID_' + label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'));
  }
}

function buildClientScript(mapMode: boolean): string {
  const script = [
    "'use strict';",
    "const mineflayer = require('@wp2508/mineflayer');",
    "const expectedItem = process.env.PAIY_EXPECTED_ITEM || '';",
    "const result = { loggedIn: false, spawned: false, username: 'PaiyTest', customItemRegistered: false };",
    "let completed = false;",
    "let timeout;",
    "function finish(code, error) {",
    "  if (completed) return;",
    "  completed = true;",
    "  if (error) result.error = String(error).slice(0, 500);",
    "  clearTimeout(timeout);",
    "  console.log('PAIY_MC_TEST_RESULT=' + JSON.stringify(result));",
    "  process.exitCode = code;",
    "}",
    "const bot = mineflayer.createBot({",
    "  host: process.env.PAIY_MC_HOST,",
    "  port: Number(process.env.PAIY_MC_PORT || 25565),",
    "  username: 'PaiyTest',",
    "  auth: 'offline',",
    "  version: process.env.PAIY_MC_VERSION || '26.3',",
    "});",
    "timeout = setTimeout(() => {",
    "  result.error = 'CLIENT_CONNECT_TIMEOUT';",
    "  try { bot.end('Paiy test timeout'); } catch { finish(1, result.error); }",
    "}, 75000);",
    "bot.once('login', () => { result.loggedIn = true; });",
    "bot.once('spawn', () => {",
    "  result.spawned = true;",
    "  result.dimension = String(bot.game && bot.game.dimension || 'unknown');",
    "  result.username = String(bot.username || 'PaiyTest');",
    "  const itemNames = Object.keys((bot.registry && bot.registry.itemsByName) || {});",
    "  const bareItemName = expectedItem.split(':').pop() || expectedItem;",
    "  result.customItemRegistered = Boolean(expectedItem) && (itemNames.includes(expectedItem) || itemNames.includes(bareItemName) || itemNames.some((name) => name.endsWith(':paiy_sword')));",
    "  try { bot.chat('paiy-integration-client-ready'); } catch {}",
    ...(mapMode ? [
      "  bot.chat('/reload');",
      "  setTimeout(() => {",
      "    bot.chat('/function ' + process.env.PAIY_MAP_FUNCTION);",
      "    setTimeout(() => {",
      "      const origin = bot.entity.position.floored();",
      "      const target = origin.offset(Number(process.env.PAIY_MAP_X), Number(process.env.PAIY_MAP_Y), Number(process.env.PAIY_MAP_Z));",
      "      const block = bot.blockAt(target);",
      "      result.mapBlockName = String(block && block.name || 'unknown');",
      "      result.mapBlockVerified = result.mapBlockName === String(process.env.PAIY_MAP_BLOCK || '').split(':').pop();",
      "      try { bot.quit(); } catch { finish(result.mapBlockVerified ? 0 : 1, result.error); }",
      "    }, 3500);",
      "  }, 2500);",
    ] : [
      "  setTimeout(() => { try { bot.quit(); } catch { finish(0); } }, 2500);",
    ]),
    "});",
    "bot.on('kicked', (reason) => { result.kickReason = String(reason).slice(0, 500); });",
    "bot.on('error', (error) => { result.error = String(error && error.message || error).slice(0, 500); });",
    "bot.once('end', () => finish(result.spawned && (!process.env.PAIY_MAP_FUNCTION || result.mapBlockVerified) ? 0 : 1, result.error));",
  ];
  return script.join('\n');
}
function engineUrl(): string {
  return config.SANDBOX_DOCKER_HOST.replace(/\/$/, '') + apiPrefix;
}

async function readLimited(response: Response, limit = 12 * 1024): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let output = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    output += decoder.decode(value, { stream: true });
    if (output.length > limit) output = output.slice(-limit);
  }
  output += decoder.decode();
  return output.slice(-limit);
}

async function dockerRequest(path: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(engineUrl() + path, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error('MINECRAFT_TEST_DOCKER_REQUEST_FAILED ' + (init.method ?? 'GET') + ' ' + path + ': ' + detail);
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1000);
    throw new Error('MINECRAFT_TEST_DOCKER_' + response.status + ': ' + detail);
  }
  return response;
}

async function ensureImage(image: string): Promise<void> {
  const check = await fetch(engineUrl() + '/images/' + encodeURIComponent(image) + '/json', {
    signal: AbortSignal.timeout(20_000),
  });
  if (check.ok) return;
  if (check.status !== 404) throw new Error('MINECRAFT_TEST_IMAGE_CHECK_FAILED_' + check.status);
  const pull = await dockerRequest('/images/create?fromImage=' + encodeURIComponent(image), { method: 'POST' }, 15 * 60_000);
  const progress = await readLimited(pull, 8 * 1024);
  if (/\"errorDetail\"\s*:\s*\{/.test(progress)) throw new Error('MINECRAFT_TEST_IMAGE_PULL_FAILED');
}

async function downloadVerifiedJar(url: string, sha256Url: string, label: string, maximumBytes: number): Promise<Buffer> {
  const [jarResponse, checksumResponse] = await Promise.all([
    fetch(url, { signal: AbortSignal.timeout(180_000) }),
    fetch(sha256Url, { signal: AbortSignal.timeout(30_000) }),
  ]);
  if (!jarResponse.ok || !checksumResponse.ok) throw new Error('MINECRAFT_TEST_' + label.toUpperCase() + '_DOWNLOAD_FAILED');
  const checksumText = (await checksumResponse.text()).trim();
  const expected = checksumText.split(/\s+/)[0]?.toLowerCase() ?? '';
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error('MINECRAFT_TEST_' + label.toUpperCase() + '_CHECKSUM_INVALID');
  const bytes = Buffer.from(await jarResponse.arrayBuffer());
  assertJar(bytes, label, maximumBytes);
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expected) throw new Error('MINECRAFT_TEST_' + label.toUpperCase() + '_CHECKSUM_MISMATCH');
  return bytes;
}

async function createVolume(name: string): Promise<void> {
  await dockerRequest('/volumes/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ Name: name, Driver: 'local', Labels: { 'com.paiy.managed': 'true', 'com.paiy.kind': 'minecraft-test' } }),
  });
}

async function removeContainer(id: string | undefined): Promise<void> {
  if (!id) return;
  await fetch(engineUrl() + '/containers/' + encodeURIComponent(id) + '?force=true&v=true', {
    method: 'DELETE',
    signal: AbortSignal.timeout(20_000),
  }).catch(() => undefined);
}

async function removeVolume(name: string): Promise<void> {
  await fetch(engineUrl() + '/volumes/' + encodeURIComponent(name) + '?force=true', {
    method: 'DELETE',
    signal: AbortSignal.timeout(20_000),
  }).catch(() => undefined);
}

async function removeNetwork(name: string): Promise<void> {
  await fetch(engineUrl() + '/networks/' + encodeURIComponent(name), {
    method: 'DELETE',
    signal: AbortSignal.timeout(20_000),
  }).catch(() => undefined);
}

async function createNetwork(name: string, taskId: string): Promise<void> {
  await dockerRequest('/networks/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Name: name,
      Driver: 'bridge',
      Internal: true,
      Attachable: false,
      Labels: { 'com.paiy.managed': 'true', 'com.paiy.kind': 'minecraft-test', 'com.paiy.task': taskId },
    }),
  });
}

async function createContainer(name: string, body: Record<string, unknown>): Promise<string> {
  const response = await dockerRequest('/containers/create?name=' + encodeURIComponent(name), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json() as { Id?: string };
  if (!result.Id) throw new Error('MINECRAFT_TEST_CONTAINER_CREATE_FAILED');
  return result.Id;
}

async function startContainer(id: string): Promise<void> {
  await dockerRequest('/containers/' + encodeURIComponent(id) + '/start', { method: 'POST' }, 30_000);
}

async function stopContainer(id: string): Promise<void> {
  await fetch(engineUrl() + '/containers/' + encodeURIComponent(id) + '/stop?t=15', {
    method: 'POST',
    signal: AbortSignal.timeout(25_000),
  }).catch(() => undefined);
}

async function containerLogs(id: string, tail = 250): Promise<string> {
  const response = await fetch(engineUrl() + '/containers/' + encodeURIComponent(id) +
    '/logs?stdout=1&stderr=1&tail=' + tail, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) return '';
  return readLimited(response, outputLimit);
}

type ContainerState = {
  State?: { Running?: boolean; Status?: string; ExitCode?: number };
  NetworkSettings?: {
    Networks?: Record<string, { IPAddress?: string }>;
  };
};

async function inspectContainer(id: string): Promise<ContainerState> {
  return await (await dockerRequest('/containers/' + encodeURIComponent(id) + '/json', {}, 15_000)).json() as ContainerState;
}

async function waitForExit(id: string, timeoutMs: number): Promise<{ exitCode: number; logs: string }> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const state = await inspectContainer(id);
    if (state.State?.Status === 'exited' || state.State?.Status === 'dead') {
      return { exitCode: Number(state.State.ExitCode ?? 1), logs: await containerLogs(id) };
    }
    if (!state.State?.Running) return { exitCode: 1, logs: await containerLogs(id) };
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('MINECRAFT_TEST_CONTAINER_TIMEOUT');
}

async function waitForServer(id: string, timeoutMs: number): Promise<{ ready: boolean; logs: string }> {
  const started = Date.now();
  let lastLogs = '';
  while (Date.now() - started < timeoutMs) {
    const state = await inspectContainer(id);
    lastLogs = await containerLogs(id);
    if (/Done \([^)]+\)! For help, type \"help\"/i.test(lastLogs)) return { ready: true, logs: lastLogs };
    if (!state.State?.Running) return { ready: false, logs: lastLogs };
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return { ready: false, logs: lastLogs };
}

async function execInContainer(id: string, command: string[], user = '0:0'): Promise<void> {
  const created = await dockerRequest('/containers/' + encodeURIComponent(id) + '/exec', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      User: user,
      WorkingDir: '/data',
      AttachStdout: true,
      AttachStderr: true,
      Tty: true,
      Cmd: command,
    }),
  });
  const exec = await created.json() as { Id?: string };
  if (!exec.Id) throw new Error('MINECRAFT_TEST_EXEC_CREATE_FAILED');
  await dockerRequest('/exec/' + encodeURIComponent(exec.Id) + '/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ Detach: false, Tty: true }),
  }, 30_000);
  const status = await (await dockerRequest('/exec/' + encodeURIComponent(exec.Id) + '/json', {}, 15_000)).json() as { ExitCode?: number | null; Running?: boolean };
  if (status.Running || status.ExitCode !== 0) throw new Error('MINECRAFT_TEST_EXEC_FAILED_' + String(status.ExitCode));
}

async function provisionClientModules(clientVolume: string, clientImage: string, clientContainerName: string): Promise<{ id: string; logs: string }> {
  const containerId = await createContainer(clientContainerName, {
    Image: clientImage,
    WorkingDir: '/client',
    Entrypoint: ['/bin/sh', '-lc'],
    Cmd: ['npm install --prefix /client --ignore-scripts --no-audit --no-fund --package-lock=false ' + clientPackage],
    Tty: true,
    AttachStdout: true,
    AttachStderr: true,
    HostConfig: {
      NetworkMode: 'bridge',
      Mounts: [{ Type: 'volume', Source: clientVolume, Target: '/client' }],
      Memory: 512 * 1024 * 1024,
      NanoCpus: 750_000_000,
      PidsLimit: 256,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges:true'],
      LogConfig: { Type: 'json-file', Config: { 'max-size': '2m', 'max-file': '1' } },
    },
    Labels: { 'com.paiy.managed': 'true', 'com.paiy.kind': 'minecraft-test-client-install' },
  });
  await startContainer(containerId);
  const completed = await waitForExit(containerId, clientInstallTimeoutMs);
  if (completed.exitCode !== 0) throw new Error('MINECRAFT_TEST_CLIENT_INSTALL_FAILED: ' + completed.logs.slice(-3000));
  return { id: containerId, logs: completed.logs };
}

export async function executeMinecraftServerTest(input: MinecraftServerTestInput): Promise<MinecraftServerTestReport> {
  if (!input.eulaAccepted) throw new Error('MINECRAFT_EULA_ACCEPTANCE_REQUIRED');
  if (!isUuid(input.taskId) || Boolean(input.modJar) === Boolean(input.datapack)) {
    throw new Error('MINECRAFT_TEST_INVALID_TASK_OR_MODE');
  }
  if (input.modJar) {
    if (!input.modId || !isSafeModId(input.modId)) throw new Error('MINECRAFT_TEST_INVALID_TASK_OR_MOD_ID');
    assertJar(input.modJar, 'MOD_JAR', 25 * 1024 * 1024);
  }
  if (input.datapack) {
    const pack = input.datapack;
    if (!/^[a-z0-9_]{1,48}_map_datapack$/.test(pack.folder) ||
        !/^[a-z0-9_]{1,48}_map:[a-z0-9_/-]{1,100}$/.test(pack.functionId) ||
        pack.functionId.includes('..') || !Array.isArray(pack.files) ||
        pack.files.length < 1 || pack.files.length > 300 ||
        !/^minecraft:[a-z0-9_]{1,64}$/.test(pack.probe.block) ||
        ![pack.probe.x,pack.probe.y,pack.probe.z].every(Number.isInteger)) {
      throw new Error('MINECRAFT_TEST_INVALID_MAP_PACKAGE');
    }
    let totalBytes = 0;
    for (const file of pack.files) {
      if (!normalizeProjectPath(file.path) || normalizeProjectPath(file.path) !== file.path ||
          typeof file.content !== 'string' || Buffer.byteLength(file.content,'utf8') > 200 * 1024) {
        throw new Error('MINECRAFT_TEST_INVALID_MAP_FILE');
      }
      totalBytes += Buffer.byteLength(file.content,'utf8');
    }
    if (totalBytes > 5 * 1024 * 1024 || !pack.files.some(file=>file.path==='pack.mcmeta')) {
      throw new Error('MINECRAFT_TEST_MAP_SIZE_OR_METADATA_INVALID');
    }
  }

  const startedAt = Date.now();
  const clientUsername = 'PaiyTest';
  const suffix = input.taskId.replace(/-/g, '').slice(0, 20);
  const volumeName = 'paiy-mc-data-' + suffix;
  const clientVolumeName = 'paiy-mc-client-' + suffix;
  const networkName = 'paiy-mc-test-' + suffix;
  const stagingName = 'paiy-mc-stage-' + suffix;
  const bootstrapName = 'paiy-mc-bootstrap-' + suffix;
  const serverName = 'paiy-mc-server-' + suffix;
  const clientInstallName = 'paiy-mc-client-install-' + suffix;
  const clientRunName = 'paiy-mc-client-run-' + suffix;
  let stagingId: string | undefined;
  let bootstrapId: string | undefined;
  let serverId: string | undefined;
  let clientInstallId: string | undefined;
  let clientRunId: string | undefined;
  let serverLogs = '';
  let clientLogs = '';
  let clientInstalled = false;
  let clientExitCode: number | null = null;
  let error: string | null = null;
  let serverStarted = false;

  try {
    // A server image is unnecessary: the same pinned Java 25 build image already
    // used by the managed Fabric build runs the official Fabric server launcher.
    await ensureImage(serverImage);
    const clientImage = config.MINECRAFT_TEST_CLIENT_IMAGE;
    await ensureImage(clientImage);
    const launcherUrl = 'https://meta.fabricmc.net/v2/versions/loader/' +
      FABRIC_PROFILE.minecraftVersion + '/' + FABRIC_PROFILE.loaderVersion + '/1.1.2/server/jar';
    const launcherResponse = await fetch(launcherUrl, { signal: AbortSignal.timeout(120_000) });
    if (!launcherResponse.ok) throw new Error('MINECRAFT_TEST_FABRIC_SERVER_LAUNCHER_DOWNLOAD_FAILED');
    const launcherJar = Buffer.from(await launcherResponse.arrayBuffer());
    assertJar(launcherJar, 'FABRIC_SERVER_LAUNCHER', 32 * 1024 * 1024);

    let fabricApiJar: Buffer | undefined;
    if (input.modJar) {
      const apiVersion = FABRIC_PROFILE.fabricApiVersion;
      const encodedApiVersion = encodeURIComponent(apiVersion);
      const apiBase = 'https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/' + encodedApiVersion + '/fabric-api-' + encodedApiVersion;
      fabricApiJar = await downloadVerifiedJar(apiBase + '.jar', apiBase + '.jar.sha256', 'FABRIC_API', 20 * 1024 * 1024);
    }

    // Deterministic names make retries clean up a previous worker's abandoned test resources.
    await removeContainer(stagingName);
    await removeContainer(bootstrapName);
    await removeContainer(serverName);
    await removeContainer(clientInstallName);
    await removeContainer(clientRunName);
    await removeNetwork(networkName);
    await removeVolume(volumeName);
    await removeVolume(clientVolumeName);
    await createVolume(volumeName);
    await createVolume(clientVolumeName);

    // Stage the official Fabric launcher and EULA consent before starting a server.
    stagingId = await createContainer(stagingName, {
      Image: serverImage,
      User: '0:0',
      WorkingDir: '/data',
      Entrypoint: ['/bin/sh', '-lc'],
      Cmd: ['sleep 900'],
      Tty: true,
      HostConfig: {
        NetworkMode: 'none',
        Mounts: [{ Type: 'volume', Source: volumeName, Target: '/data' }],
        Memory: 128 * 1024 * 1024,
        NanoCpus: 250_000_000,
        PidsLimit: 64,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
      },
      Labels: { 'com.paiy.managed': 'true', 'com.paiy.kind': 'minecraft-test-stage', 'com.paiy.task': input.taskId },
    });
    await startContainer(stagingId);
    const baseArchive = createTar([
      { path: 'fabric-server-launch.jar', content: launcherJar },
      { path: 'eula.txt', content: 'eula=true\n' },
      { path: 'ops.json', content: JSON.stringify([{uuid:offlinePlayerUuid(clientUsername),name:clientUsername,level:4,bypassesPlayerLimit:false}],null,2)+'\\n' },
      { path: 'server.properties', content: [
        'online-mode=false', 'view-distance=4', 'simulation-distance=4', 'difficulty=peaceful',
        'gamemode=creative', 'motd=Paiy Isolated Test', 'max-players=2', 'spawn-protection=0',
        'pvp=false', 'spawn-monsters=false', 'allow-flight=true', 'enable-command-block=false',
        'enable-rcon=false', 'white-list=false', 'server-port=25565', '',
      ].join('\n') },
    ]);
    await dockerRequest('/containers/' + encodeURIComponent(stagingId) + '/archive?path=%2Fdata', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/x-tar', 'Content-Length': String(baseArchive.length) },
      body: new Uint8Array(baseArchive),
    }, 30_000);
    await execInContainer(stagingId, ['/bin/sh', '-lc', 'mkdir -p /data/mods /data/world/datapacks && chmod 0777 /data']);
    await removeContainer(stagingId);
    stagingId = undefined;

    // First boot is a clean Fabric server with no project code; only trusted launcher/server files execute while network egress is available.
    bootstrapId = await createContainer(bootstrapName, {
      Image: serverImage,
      User: '65534:65534',
      WorkingDir: '/data',
      Entrypoint: ['/bin/sh', '-lc'],
      Cmd: ['exec java -Xms256M -Xmx768M -Djava.io.tmpdir=/tmp -jar fabric-server-launch.jar nogui'],
      Env: ['HOME=/tmp'],
      Tty: true,
      AttachStdout: true,
      AttachStderr: true,
      HostConfig: {
        NetworkMode: 'bridge',
        Mounts: [{ Type: 'volume', Source: volumeName, Target: '/data' }],
        Memory: 1024 * 1024 * 1024,
        NanoCpus: 1_500_000_000,
        PidsLimit: 256,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
        LogConfig: { Type: 'json-file', Config: { 'max-size': '8m', 'max-file': '1' } },
      },
      Labels: { 'com.paiy.managed': 'true', 'com.paiy.kind': 'minecraft-test-bootstrap', 'com.paiy.task': input.taskId },
    });
    await startContainer(bootstrapId);
    const bootstrap = await waitForServer(bootstrapId, serverReadyTimeoutMs);
    serverLogs += '--- FABRIC SERVER BOOTSTRAP ---\n' + bootstrap.logs;
    if (!bootstrap.ready) throw new Error('MINECRAFT_TEST_FABRIC_SERVER_BOOTSTRAP_FAILED');

    // Project mod code is copied only after the networked bootstrap is finished.
    const integrationFiles: Array<{path:string;content:string|Buffer}> = [];
    if (input.modJar && fabricApiJar) {
      integrationFiles.push(
        { path: 'mods/fabric-api.jar', content: fabricApiJar },
        { path: 'mods/paiy-project-mod.jar', content: input.modJar },
      );
    }
    if (input.datapack) {
      for (const file of input.datapack.files) {
        integrationFiles.push({
          path: 'world/datapacks/' + input.datapack.folder + '/' + file.path,
          content: file.content,
        });
      }
    }
    const modsArchive = createTar(integrationFiles);
    await dockerRequest('/containers/' + encodeURIComponent(bootstrapId) + '/archive?path=%2Fdata', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/x-tar', 'Content-Length': String(modsArchive.length) },
      body: new Uint8Array(modsArchive),
    }, 30_000);
    await execInContainer(bootstrapId, ['/bin/sh', '-lc', input.modJar ? 'test -r /data/mods/paiy-project-mod.jar' : 'test -r /data/world/datapacks/' + input.datapack!.folder + '/pack.mcmeta'], '65534:65534');
    await stopContainer(bootstrapId);
    await removeContainer(bootstrapId);
    bootstrapId = undefined;

    // The test server and its client share an internal-only network with no internet route or published host port.
    await createNetwork(networkName, input.taskId);
    serverId = await createContainer(serverName, {
      Image: serverImage,
      User: '65534:65534',
      WorkingDir: '/data',
      Entrypoint: ['/bin/sh', '-lc'],
      Cmd: ['exec java -Xms256M -Xmx768M -jar fabric-server-launch.jar nogui'],
      Tty: true,
      AttachStdout: true,
      AttachStderr: true,
      HostConfig: {
        NetworkMode: networkName,
        Mounts: [{ Type: 'volume', Source: volumeName, Target: '/data' }],
        
        Memory: 1024 * 1024 * 1024,
        NanoCpus: 1_500_000_000,
        PidsLimit: 256,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
        ReadonlyRootfs: true,
        Tmpfs: { '/tmp': 'rw,nosuid,size=32m' },
        LogConfig: { Type: 'json-file', Config: { 'max-size': '8m', 'max-file': '1' } },
      },
      Labels: { 'com.paiy.managed': 'true', 'com.paiy.kind': 'minecraft-test-server', 'com.paiy.task': input.taskId },
    });
    await startContainer(serverId);
    const liveServer = await waitForServer(serverId, 180_000);
    serverLogs += '\n--- ISOLATED FABRIC SERVER ---\n' + liveServer.logs;
    serverStarted = liveServer.ready;
    if (!serverStarted) throw new Error('MINECRAFT_TEST_ISOLATED_SERVER_FAILED');

    const serverState = await inspectContainer(serverId);
    const networkAddress = Object.values(serverState.NetworkSettings?.Networks ?? {}).find((entry) => entry.IPAddress)?.IPAddress;
    if (!networkAddress) throw new Error('MINECRAFT_TEST_SERVER_NETWORK_ADDRESS_MISSING');

    const clientInstall = await provisionClientModules(clientVolumeName, clientImage, clientInstallName);
    clientInstallId = clientInstall.id;
    clientInstalled = true;

    const clientScript = buildClientScript(Boolean(input.datapack));
    clientRunId = await createContainer(clientRunName, {
      Image: clientImage,
      User: '65534:65534',
      WorkingDir: '/client',
      Entrypoint: ['node', '-e'],
      Cmd: [clientScript],
      Env: [
        'HOME=/tmp',
        'PAIY_MC_HOST=' + networkAddress,
        'PAIY_MC_PORT=25565',
        'PAIY_MC_VERSION=' + FABRIC_PROFILE.minecraftVersion,
        ...(input.modId ? ['PAIY_EXPECTED_ITEM=' + input.modId + ':paiy_sword'] : []),
        ...(input.datapack ? [
          'PAIY_MAP_FUNCTION=' + input.datapack.functionId,
          'PAIY_MAP_X=' + input.datapack.probe.x,
          'PAIY_MAP_Y=' + input.datapack.probe.y,
          'PAIY_MAP_Z=' + input.datapack.probe.z,
          'PAIY_MAP_BLOCK=' + input.datapack.probe.block,
        ] : []),
      ],
      Tty: true,
      AttachStdout: true,
      AttachStderr: true,
      HostConfig: {
        NetworkMode: networkName,
        Mounts: [{ Type: 'volume', Source: clientVolumeName, Target: '/client', ReadOnly: true }],
        Memory: 384 * 1024 * 1024,
        NanoCpus: 750_000_000,
        PidsLimit: 128,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
        ReadonlyRootfs: true,
        Tmpfs: { '/tmp': 'rw,noexec,nosuid,size=16m' },
        LogConfig: { Type: 'json-file', Config: { 'max-size': '2m', 'max-file': '1' } },
      },
      Labels: { 'com.paiy.managed': 'true', 'com.paiy.kind': 'minecraft-test-client', 'com.paiy.task': input.taskId },
    });
    await startContainer(clientRunId);
    const client = await waitForExit(clientRunId, clientConnectTimeoutMs);
    clientExitCode = client.exitCode;
    clientLogs = client.logs;
    if (client.exitCode !== 0) error = 'MINECRAFT_TEST_CLIENT_FAILED_' + client.exitCode;
  } catch (failure) {
    error = failure instanceof Error ? failure.message : String(failure);
    if (serverId) serverLogs += '\n--- SERVER FAILURE LOGS ---\n' + await containerLogs(serverId).catch(() => '');
    if (bootstrapId) serverLogs += '\n--- BOOTSTRAP FAILURE LOGS ---\n' + await containerLogs(bootstrapId).catch(() => '');
    if (clientRunId) clientLogs += '\n--- CLIENT FAILURE LOGS ---\n' + await containerLogs(clientRunId).catch(() => '');
  } finally {
    await Promise.all([
      removeContainer(clientRunId),
      removeContainer(clientInstallId),
      removeContainer(serverId),
      removeContainer(bootstrapId),
      removeContainer(stagingId),
    ]);
    await removeNetwork(networkName);
    await Promise.all([removeVolume(clientVolumeName), removeVolume(volumeName)]);
  }

  const report = summarizeMinecraftServerTest({
    modId: input.modId ?? null,
    mapProbe: input.datapack?.probe,
    serverLogs,
    clientLogs,
    clientInstalled,
    clientExitCode,
    durationMs: Date.now() - startedAt,
  });
  return {
    ...report,
    clientInstalled,
    serverStarted: serverStarted && report.serverStarted,
    passed: Boolean(serverStarted && clientInstalled && report.passed && !error),
    error: error ?? report.error,
  };
}
