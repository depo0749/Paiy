import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MINECRAFT_RESOURCE_PACK_PROFILE,
  buildMinecraftResourcePackZip,
  createMinecraftResourcePack,
  validateMinecraftResourcePack,
} from './minecraft-resource-pack.js';

const options = {
  name: 'Paiy Sword Resources',
  namespace: 'paiy_adventure',
  description: 'Textures and models for Paiy Adventure',
};

test('creates a Java 26.3 resource pack with the 97.1 format profile', () => {
  const pack = createMinecraftResourcePack(options);
  assert.equal(pack.packRoot, 'minecraft/resourcepacks/paiy_adventure_resourcepack');
  assert.deepEqual(MINECRAFT_RESOURCE_PACK_PROFILE.resourcePackFormat, [97, 1]);
  assert.ok(pack.files.some((file) => file.path.endsWith('/pack.mcmeta')));
  assert.ok(pack.files.some((file) => file.path.endsWith('/textures/item/paiy_sword.png.b64')));
});

test('validates metadata, item model, language and PNG assets', () => {
  const pack = createMinecraftResourcePack(options);
  const report = validateMinecraftResourcePack(pack.files, pack.packRoot);
  assert.equal(report.valid, true, report.errors.join(', '));
  assert.equal(report.checkedFiles, 6);
  assert.equal(report.namespace, options.namespace);
});

test('rejects bad namespaces, invalid JSON and wrong resource pack formats', () => {
  assert.throws(() => createMinecraftResourcePack({ ...options, namespace: '../unsafe' }), /INVALID_RESOURCE_PACK_NAMESPACE/);
  const pack = createMinecraftResourcePack(options);
  const invalidJson = pack.files.map((file) => file.path.endsWith('pack.mcmeta') ? { ...file, content: '{' } : file);
  assert.ok(validateMinecraftResourcePack(invalidJson, pack.packRoot).errors.includes('RESOURCE_PACK_MCMETA_INVALID_JSON'));
  const wrongFormat = pack.files.map((file) => file.path.endsWith('pack.mcmeta')
    ? { ...file, content: JSON.stringify({ pack: { description: 'wrong', min_format: [97, 0], max_format: [97, 0] } }) }
    : file);
  assert.ok(validateMinecraftResourcePack(wrongFormat, pack.packRoot).errors.includes('RESOURCE_PACK_FORMAT_MISMATCH'));
});

test('exports pack.mcmeta and a decoded binary PNG at the resource pack root', () => {
  const pack = createMinecraftResourcePack(options);
  const zip = buildMinecraftResourcePackZip(pack.files, pack.packRoot);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const centralDirectoryOffset = zip.readUInt32LE(zip.length - 6);
  assert.equal(zip.readUInt32LE(centralDirectoryOffset), 0x02014b50);
  const archiveText = zip.toString('binary');
  assert.ok(archiveText.includes('pack.mcmeta'));
  assert.ok(archiveText.includes('assets/paiy_adventure/textures/item/paiy_sword.png'));
  const localNameLength = zip.readUInt16LE(26);
  const firstFileName = zip.toString('utf8', 30, 30 + localNameLength);
  assert.equal(firstFileName, 'assets/paiy_adventure/items/paiy_sword.json');
});

test('rejects a malformed PNG Base64 texture instead of exporting text as an image', () => {
  const pack = createMinecraftResourcePack(options);
  const broken = pack.files.map((file) => file.path.endsWith('.png.b64') ? { ...file, content: 'not-a-png' } : file);
  assert.ok(validateMinecraftResourcePack(broken, pack.packRoot).errors.includes('RESOURCE_PACK_TEXTURE_PNG_INVALID'));
});
