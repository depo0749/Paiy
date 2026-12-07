import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMinecraftDatapackZip, createMinecraftDatapack, validateMinecraftDatapack } from './minecraft-datapack.js';

const options = { name: 'Paiy Demo', namespace: 'paiy_demo', description: 'Paiy demo datapack', targetVersion: '26.3', dataPackFormat: '121.0' };

test('creates a versioned Java datapack scaffold with load/tick and a sample function', () => {
  const pack = createMinecraftDatapack(options);
  assert.equal(pack.packRoot, 'datapacks/paiy_demo_datapack');
  assert.ok(pack.files.some((file) => file.path.endsWith('/pack.mcmeta')));
  assert.ok(pack.files.some((file) => file.path.endsWith('/function/hello.mcfunction')));
  assert.ok(pack.files.some((file) => file.path.endsWith('/tags/function/load.json')));
  const metadata = JSON.parse(pack.files.find((file) => file.path.endsWith('/pack.mcmeta'))!.content);
  assert.deepEqual(metadata.pack.min_format, [121, 0]);
  assert.deepEqual(metadata.pack.max_format, [121, 0]);
});

test('validates scaffold metadata, JSON, function tags and namespaced functions', () => {
  const pack = createMinecraftDatapack(options);
  const report = validateMinecraftDatapack(pack.files, pack.packRoot);
  assert.equal(report.valid, true, report.errors.join(', '));
  assert.equal(report.checkedFiles, pack.files.length);
  assert.deepEqual(report.minFormat, [121, 0]);
  assert.equal(report.targetVersion, '26.3');
});

test('reports invalid metadata and unresolved function tag targets', () => {
  const pack = createMinecraftDatapack(options);
  const broken = pack.files.map((file) => file.path.endsWith('/pack.mcmeta')
    ? { ...file, content: '{ invalid json' }
    : file.path.endsWith('/tags/function/load.json')
      ? { ...file, content: JSON.stringify({ values: ['paiy_demo:missing'] }) }
      : file);
  const report = validateMinecraftDatapack(broken, pack.packRoot);
  assert.equal(report.valid, false);
  assert.ok(report.errors.includes('PACK_MCMETA_INVALID_JSON'));
  assert.ok(report.errors.includes('FUNCTION_TAG_TARGET_MISSING:paiy_demo:missing'));
});

test('rejects unsafe namespaces, unsupported formats and reversed format ranges', () => {
  assert.throws(() => createMinecraftDatapack({ ...options, namespace: '../escape' }), /INVALID_DATAPACK_NAMESPACE/);
  assert.throws(() => createMinecraftDatapack({ ...options, namespace: '..' }), /INVALID_DATAPACK_NAMESPACE/);
  assert.throws(() => createMinecraftDatapack({ ...options, namespace: 'minecraft' }), /INVALID_DATAPACK_NAMESPACE/);
  assert.throws(() => createMinecraftDatapack({ ...options, dataPackFormat: 'x.y' }), /INVALID_DATAPACK_FORMAT/);
  const pack = createMinecraftDatapack(options);
  const badMeta = JSON.stringify({ pack: { description: 'x', min_format: [122, 0], max_format: [121, 0] } });
  const broken = pack.files.map((file) => file.path.endsWith('/pack.mcmeta') ? { ...file, content: badMeta } : file);
  assert.ok(validateMinecraftDatapack(broken, pack.packRoot).errors.includes('PACK_FORMAT_RANGE_REVERSED'));
});

test('rejects slash-prefixed commands in function files', () => {
  const pack = createMinecraftDatapack(options);
  const broken = pack.files.map((file) => file.path.endsWith('/hello.mcfunction')
    ? { ...file, content: '/say should-not-start-with-slash\n' }
    : file);
  assert.ok(validateMinecraftDatapack(broken, pack.packRoot).errors.some((error) => error.startsWith('FUNCTION_COMMAND_HAS_LEADING_SLASH:')));
});

test('exports a standard ZIP with files rooted at pack.mcmeta', () => {
  const pack = createMinecraftDatapack(options);
  const archive = buildMinecraftDatapackZip(pack.files, pack.packRoot);
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
  assert.ok(archive.includes(Buffer.from('pack.mcmeta')));
  assert.ok(archive.includes(Buffer.from('data/paiy_demo/function/hello.mcfunction')));
});
