export type MinecraftClientReport = {
  loggedIn?: boolean;
  spawned?: boolean;
  username?: string;
  dimension?: string;
  customItemRegistered?: boolean;
  mapBlockName?: string;
  mapBlockVerified?: boolean;
  error?: string;
  kickReason?: string;
};

export type MinecraftServerTestReport = {
  passed: boolean;
  eulaAccepted: true;
  minecraftVersion: string;
  loaderVersion: string;
  fabricApiVersion: string;
  modId: string;
  mapBlockVerified: boolean;
  mapBlockName: string | null;
  mapExpectedBlock: string | null;
  serverStarted: boolean;
  modLoaded: boolean;
  clientInstalled: boolean;
  clientConnected: boolean;
  clientSpawned: boolean;
  customItemRegistered: boolean;
  clientUsername: string;
  durationMs: number;
  serverLogs: string;
  clientLogs: string;
  error: string | null;
};

export function parseMinecraftClientReport(output: string): MinecraftClientReport | null {
  const marker = 'PAIY_MC_TEST_RESULT=';
  const line = output.split(/\r?\n/).reverse().find((value) => value.includes(marker));
  if (!line) return null;
  try {
    const parsed: unknown = JSON.parse(line.slice(line.indexOf(marker) + marker.length));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as MinecraftClientReport;
  } catch {
    return null;
  }
}

export function summarizeMinecraftServerTest(input: {
  modId?: string | null;
  mapProbe?: { block: string };
  serverLogs: string;
  clientLogs: string;
  clientInstalled: boolean;
  clientExitCode: number | null;
  durationMs: number;
}): MinecraftServerTestReport {
  const client = parseMinecraftClientReport(input.clientLogs);
  const serverStarted = /Done \([^)]+\)! For help, type "help"/i.test(input.serverLogs);
  const requiresMod = typeof input.modId === 'string' && input.modId.length > 0;
  const modLoaded = !requiresMod || input.serverLogs.includes(input.modId + ' initialized for Minecraft 26.3');
  const clientConnected = client?.loggedIn === true;
  const clientSpawned = client?.spawned === true;
  const customItemRegistered = requiresMod && client?.customItemRegistered === true;
  const mapBlockVerified = input.mapProbe
    ? client?.mapBlockVerified === true && client?.mapBlockName === input.mapProbe.block.split(':').pop()
    : false;
  const passed = serverStarted && modLoaded && input.clientInstalled &&
    clientConnected && clientSpawned && (input.mapProbe ? mapBlockVerified : customItemRegistered) &&
    input.clientExitCode === 0;
  const errors: string[] = [];
  if (!serverStarted) errors.push('MINECRAFT_SERVER_NOT_READY');
  if (!modLoaded) errors.push('FABRIC_MOD_INITIALIZER_NOT_SEEN');
  if (!input.clientInstalled) errors.push('MINECRAFT_TEST_CLIENT_NOT_INSTALLED');
  if (!clientConnected) errors.push('MINECRAFT_TEST_CLIENT_LOGIN_FAILED');
  if (!clientSpawned) errors.push('MINECRAFT_TEST_CLIENT_DID_NOT_SPAWN');
  if (requiresMod && !customItemRegistered) errors.push('MINECRAFT_CUSTOM_ITEM_NOT_REGISTERED');
  if (input.mapProbe && !mapBlockVerified) errors.push('MINECRAFT_MAP_BLOCK_NOT_VERIFIED');
  if (input.clientExitCode !== 0) errors.push('MINECRAFT_TEST_CLIENT_EXIT_' + String(input.clientExitCode));
  if (!client && !errors.length) errors.push('MINECRAFT_TEST_CLIENT_REPORT_MISSING');
  return {
    passed,
    eulaAccepted: true,
    minecraftVersion: '26.3',
    loaderVersion: '0.20.1',
    fabricApiVersion: '0.169.0+26.3',
    modId: input.modId ?? '',
    mapBlockVerified,
    mapBlockName: client?.mapBlockName ?? null,
    mapExpectedBlock: input.mapProbe?.block ?? null,
    serverStarted,
    modLoaded,
    clientInstalled: input.clientInstalled,
    clientConnected,
    clientSpawned,
    customItemRegistered,
    clientUsername: client?.username ?? 'PaiyTest',
    durationMs: input.durationMs,
    serverLogs: input.serverLogs.slice(-120 * 1024),
    clientLogs: input.clientLogs.slice(-32 * 1024),
    error: errors.length ? errors.join(';') : null,
  };
}
