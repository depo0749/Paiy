import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FABRIC_PROFILE,
  createFabricModProject,
  prepareManagedFabricBuild,
  validateFabricModProject,
} from './minecraft-fabric.js';

const options = {
  name: 'Paiy Adventure',
  modId: 'paiy_adventure',
  description: 'A sample adventure mod built with Paiy',
};

test('creates a Fabric 26.3 project with Java 25 and official metadata profile', () => {
  const project = createFabricModProject(options);
  assert.equal(project.modRoot, 'minecraft/fabric/paiy_adventure');
  assert.equal(project.metadata.entrypoint, 'com.paiy.mods.paiy_adventure.PaiyMod');
  assert.equal(FABRIC_PROFILE.minecraftVersion, '26.3');
  assert.equal(FABRIC_PROFILE.javaVersion, 25);
  assert.ok(project.files.some((file) => file.path.endsWith('/build.gradle')));
  assert.ok(project.files.some((file) => file.path.endsWith('/settings.gradle')));
  assert.ok(project.files.some((file) => file.path.endsWith('/src/main/resources/fabric.mod.json')));
  assert.ok(project.files.some((file) => file.path.endsWith('/PaiyMod.java')));
});

test('creates a registered starter sword with model, language and PNG texture resources', () => {
  const project = createFabricModProject(options);
  const source = project.files.find((file) => file.path.endsWith('/PaiyItems.java'))?.content ?? '';
  assert.ok(source.includes('ToolMaterial.DIAMOND'));
  assert.ok(source.includes('CreativeModeTabs.COMBAT'));
  assert.ok(project.files.some((file) => file.path.endsWith('/items/paiy_sword.json')));
  assert.ok(project.files.some((file) => file.path.endsWith('/models/item/paiy_sword.json')));
  assert.ok(project.files.some((file) => file.path.endsWith('/lang/en_us.json')));
  assert.ok(project.files.some((file) => file.path.endsWith('/textures/item/paiy_sword.png.b64')));
  const build = prepareManagedFabricBuild(project.files, project.modRoot);
  const texture = build.files.find((file) => file.path.endsWith('/textures/item/paiy_sword.png'));
  assert.ok(texture && Buffer.isBuffer(texture.content));
  assert.equal((texture?.content as Buffer).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
});

test('creates a configurable sword and stores its values in a Paiy config file', () => {
  const project = createFabricModProject({
    ...options,
    swordMaterial: 'NETHERITE',
    swordAttackDamage: 5.5,
    swordAttackSpeed: -2.1,
    swordDurability: 2500,
  });
  const configFile = project.files.find((file) => file.path.endsWith('/paiy/fabric-sword.json'));
  assert.ok(configFile);
  const config = JSON.parse(configFile!.content);
  assert.equal(config.swordMaterial, 'NETHERITE');
  assert.equal(config.swordAttackDamage, 5.5);
  assert.equal(config.swordAttackSpeed, -2.1);
  assert.equal(config.swordDurability, 2500);
  const source = project.files.find((file) => file.path.endsWith('/PaiyItems.java'))?.content ?? '';
  assert.ok(source.includes('ToolMaterial.NETHERITE'));
  assert.ok(source.includes('5.5F, -2.1F'));
  assert.ok(source.includes('.durability(2500)'));
});

test('rejects out-of-range sword values and unsupported materials', () => {
  assert.throws(() => createFabricModProject({ ...options, swordMaterial: 'INVALID' as never }), /INVALID_FABRIC_SWORD_MATERIAL/);
  assert.throws(() => createFabricModProject({ ...options, swordAttackDamage: 21 }), /INVALID_FABRIC_SWORD_ATTACK_DAMAGE/);
  assert.throws(() => createFabricModProject({ ...options, swordAttackSpeed: 4.1 }), /INVALID_FABRIC_SWORD_ATTACK_SPEED/);
  assert.throws(() => createFabricModProject({ ...options, swordDurability: 0 }), /INVALID_FABRIC_SWORD_DURABILITY/);
});

test('validates mod metadata, dependency profile and main Java entrypoint', () => {
  const project = createFabricModProject(options);
  const report = validateFabricModProject(project.files, project.modRoot);
  assert.equal(report.valid, true, report.errors.join(', '));
  assert.equal(report.javaFiles, 2);
  assert.equal(report.resourceFiles, 6);
  assert.equal(report.modId, options.modId);
});

test('rejects invalid ids, mismatched root, invalid JSON and missing source', () => {
  assert.throws(() => createFabricModProject({ ...options, modId: '../escape' }), /INVALID_FABRIC_MOD_ID/);
  const project = createFabricModProject(options);
  assert.ok(validateFabricModProject(project.files, 'minecraft/fabric/other').errors.includes('FABRIC_MOD_ID_ROOT_MISMATCH'));
  const badJson = project.files.map((file) => file.path.endsWith('fabric.mod.json') ? { ...file, content: '{' } : file);
  assert.ok(validateFabricModProject(badJson, project.modRoot).errors.includes('FABRIC_MOD_METADATA_INVALID_JSON'));
  const noSource = project.files.filter((file) => !file.path.endsWith('/PaiyMod.java'));
  assert.ok(validateFabricModProject(noSource, project.modRoot).errors.includes('FABRIC_MOD_MAIN_SOURCE_MISSING'));
  const invalidSwordConfig = project.files.map((file) => file.path.endsWith('/paiy/fabric-sword.json')
    ? { ...file, content: JSON.stringify({ item: 'paiy_sword', swordMaterial: 'MODDED', swordAttackDamage: 3, swordAttackSpeed: -2.4, swordDurability: null }) }
    : file);
  assert.ok(validateFabricModProject(invalidSwordConfig, project.modRoot).errors.includes('FABRIC_MOD_SWORD_CONFIG_INVALID'));
});

test('managed build replaces user Gradle scripts and only includes Java sources/resources', () => {
  const project = createFabricModProject(options);
  const edited = project.files.map((file) => file.path.endsWith('/build.gradle')
    ? { ...file, content: "throw new Error('untrusted build script');" }
    : file);
  edited.push({ path: project.modRoot + '/buildSrc/src/main/groovy/Evil.groovy', content: "println 'must not run'" });
  edited.push({ path: project.modRoot + '/src/main/resources/assets/paiy_adventure/test.txt', content: 'asset' });
  const prepared = prepareManagedFabricBuild(edited, project.modRoot);
  assert.ok(!prepared.files.some((file) => file.content.includes('untrusted build script')));
  assert.ok(!prepared.files.some((file) => file.path.includes('buildSrc')));
  assert.ok(prepared.files.some((file) => file.path === 'src/main/resources/assets/paiy_adventure/test.txt'));
  assert.ok(prepared.files.some((file) => file.path === 'build.gradle' && file.content.includes('net.fabricmc.fabric-loom')));
  assert.ok(prepared.files.find((file) => file.path === 'build.gradle')!.content.includes('options.compilerArgs.add("-proc:none")'));
  const configured = createFabricModProject({ ...options, swordMaterial: 'IRON', swordAttackDamage: 4.25, swordAttackSpeed: -2.3, swordDurability: 1400 });
  const editedConfigured = configured.files.map((file) => file.path.endsWith('/PaiyItems.java')
    ? { ...file, content: "throw new Error('must be regenerated from Paiy config');" }
    : file);
  const preparedConfigured = prepareManagedFabricBuild(editedConfigured, configured.modRoot);
  const generatedSword = preparedConfigured.files.find((file) => file.path === 'src/main/java/com/paiy/mods/paiy_adventure/PaiyItems.java');
  assert.ok(generatedSword);
  assert.ok(generatedSword!.content.includes('ToolMaterial.IRON'));
  assert.ok(generatedSword!.content.includes('4.25F, -2.3F'));
  assert.ok(generatedSword!.content.includes('.durability(1400)'));
  assert.ok(!generatedSword!.content.includes('must be regenerated from Paiy config'));
});

test('rejects unsafe project files and excessive build workspaces', () => {
  const project = createFabricModProject(options);
  const unsafe = [...project.files, { path: project.modRoot + '/../escape.java', content: 'class X {}' }];
  assert.ok(validateFabricModProject(unsafe, project.modRoot).errors.some((error) => error.startsWith('FABRIC_MOD_UNSAFE_OR_DUPLICATE_FILE:')));
});
