export type MinecraftClientReport = {
  loggedIn?: boolean;
  spawned?: boolean;
  username?: string;
  dimension?: string;
  customItemRegistered?: boolean;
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
  modId: string;
  serverLogs: string;
  clientLogs: string;
  clientInstalled: boolean;
  clientExitCode: number | null;
  durationMs: number;
}): MinecraftServerTestReport {
  const client = parseMinecraftClientReport(input.clientLogs);
  const serverStarted = /Done \([^)]+\)! For help, type "help"/i.test(input.serverLogs);
  const modLoaded = input.serverLogs.includes(input.modId + ' initialized for Minecraft 26.3');
  const clientConnected = client?.loggedIn === true;
  const clientSpawned = client?.spawned === true;
  const customItemRegistered = client?.customItemRegistered === true;
  const passed = serverStarted && modLoaded && input.clientInstalled &&
    clientConnected && clientSpawned && customItemRegistered && input.clientExitCode === 0;
  const errors: string[] = [];
  if (!serverStarted) errors.push('MINECRAFT_SERVER_NOT_READY');
  if (!modLoaded) errors.push('FABRIC_MOD_INITIALIZER_NOT_SEEN');
  if (!input.clientInstalled) errors.push('MINECRAFT_TEST_CLIENT_NOT_INSTALLED');
  if (!clientConnected) errors.push('MINECRAFT_TEST_CLIENT_LOGIN_FAILED');
  if (!clientSpawned) errors.push('MINECRAFT_TEST_CLIENT_DID_NOT_SPAWN');
  if (!customItemRegistered) errors.push('MINECRAFT_CUSTOM_ITEM_NOT_REGISTERED');
  if (input.clientExitCode !== 0) errors.push('MINECRAFT_TEST_CLIENT_EXIT_' + String(input.clientExitCode));
  if (!client && !errors.length) errors.push('MINECRAFT_TEST_CLIENT_REPORT_MISSING');
  return {
    passed,
    eulaAccepted: true,
    minecraftVersion: '26.3',
    loaderVersion: '0.20.1',
    fabricApiVersion: '0.169.0+26.3',
    modId: input.modId,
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
