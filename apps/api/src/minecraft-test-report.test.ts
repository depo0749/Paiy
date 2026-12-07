import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMinecraftClientReport, summarizeMinecraftServerTest } from './minecraft-test-report.js';

const successClientLog = 'PAIY_MC_TEST_RESULT=' + JSON.stringify({
  loggedIn: true,
  spawned: true,
  username: 'PaiyTest',
  dimension: 'minecraft:overworld',
  customItemRegistered: true,
});

test('passes only after server startup, mod load, client login/spawn and custom item registration', () => {
  const report = summarizeMinecraftServerTest({
    modId: 'paiy_adventure',
    serverLogs: [
      '[Server thread/INFO]: paiy_adventure initialized for Minecraft 26.3',
      '[Server thread/INFO]: Done (3.2s)! For help, type "help"',
    ].join('\n'),
    clientLogs: successClientLog,
    clientInstalled: true,
    clientExitCode: 0,
    durationMs: 12_345,
  });
  assert.equal(report.passed, true);
  assert.equal(report.eulaAccepted, true);
  assert.equal(report.minecraftVersion, '26.3');
  assert.equal(report.loaderVersion, '0.20.1');
  assert.equal(report.fabricApiVersion, '0.169.0+26.3');
  assert.equal(report.serverStarted, true);
  assert.equal(report.modLoaded, true);
  assert.equal(report.clientInstalled, true);
  assert.equal(report.clientConnected, true);
  assert.equal(report.clientSpawned, true);
  assert.equal(report.customItemRegistered, true);
  assert.equal(report.clientUsername, 'PaiyTest');
  assert.equal(report.error, null);
});

test('rejects reports without a successful custom item inventory check', () => {
  const report = summarizeMinecraftServerTest({
    modId: 'paiy_adventure',
    serverLogs: 'Done (3.2s)! For help, type "help"\npaiy_adventure initialized for Minecraft 26.3',
    clientLogs: 'PAIY_MC_TEST_RESULT={"loggedIn":true,"spawned":true,"customItemRegistered":false}',
    clientInstalled: true,
    clientExitCode: 0,
    durationMs: 1000,
  });
  assert.equal(report.passed, false);
  assert.match(report.error ?? '', /MINECRAFT_CUSTOM_ITEM_NOT_REGISTERED/);
});

test('reports server, mod, client and spawn failures independently', () => {
  const report = summarizeMinecraftServerTest({
    modId: 'paiy_adventure',
    serverLogs: 'Starting server',
    clientLogs: 'PAIY_MC_TEST_RESULT={"loggedIn":false,"spawned":false}',
    clientInstalled: false,
    clientExitCode: 1,
    durationMs: 500,
  });
  assert.equal(report.passed, false);
  for (const expected of [
    'MINECRAFT_SERVER_NOT_READY',
    'FABRIC_MOD_INITIALIZER_NOT_SEEN',
    'MINECRAFT_TEST_CLIENT_NOT_INSTALLED',
    'MINECRAFT_TEST_CLIENT_LOGIN_FAILED',
    'MINECRAFT_TEST_CLIENT_DID_NOT_SPAWN',
    'MINECRAFT_CUSTOM_ITEM_NOT_REGISTERED',
    'MINECRAFT_TEST_CLIENT_EXIT_1',
  ]) assert.ok(report.error?.includes(expected), expected);
});

test('ignores malformed or missing machine-readable client reports', () => {
  assert.equal(parseMinecraftClientReport('no marker'), null);
  assert.equal(parseMinecraftClientReport('PAIY_MC_TEST_RESULT={invalid'), null);
});


test('passes a real-world map check only when the expected block is read at its probe coordinate', () => {
  const serverLogs = 'Done (3.2s)! For help, type "help"';
  const clientLogs = 'PAIY_MC_TEST_RESULT=' + JSON.stringify({
    loggedIn: true,
    spawned: true,
    username: 'PaiyTest',
    mapBlockName: 'stone',
    mapBlockVerified: true,
  });
  const report = summarizeMinecraftServerTest({
    mapProbe: { block: 'minecraft:stone' },
    serverLogs,
    clientLogs,
    clientInstalled: true,
    clientExitCode: 0,
    durationMs: 5000,
  });
  assert.equal(report.passed, true);
  assert.equal(report.modLoaded, true);
  assert.equal(report.mapBlockVerified, true);
  assert.equal(report.mapBlockName, 'stone');
  assert.equal(report.mapExpectedBlock, 'minecraft:stone');
  assert.equal(report.customItemRegistered, false);
});

test('rejects a map whose client reads a different block or cannot verify the placement', () => {
  const report = summarizeMinecraftServerTest({
    mapProbe: { block: 'minecraft:stone' },
    serverLogs: 'Done (3.2s)! For help, type "help"',
    clientLogs: 'PAIY_MC_TEST_RESULT=' + JSON.stringify({
      loggedIn: true, spawned: true, mapBlockName: 'dirt', mapBlockVerified: false,
    }),
    clientInstalled: true,
    clientExitCode: 1,
    durationMs: 5000,
  });
  assert.equal(report.passed, false);
  assert.equal(report.mapBlockVerified, false);
  assert.match(report.error ?? '', /MINECRAFT_MAP_BLOCK_NOT_VERIFIED/);
});
