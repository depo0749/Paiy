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

test('validates mod metadata, dependency profile and main Java entrypoint', () => {
  const project = createFabricModProject(options);
  const report = validateFabricModProject(project.files, project.modRoot);
  assert.equal(report.valid, true, report.errors.join(', '));
  assert.equal(report.javaFiles, 1);
  assert.equal(report.resourceFiles, 1);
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
});

test('rejects unsafe project files and excessive build workspaces', () => {
  const project = createFabricModProject(options);
  const unsafe = [...project.files, { path: project.modRoot + '/../escape.java', content: 'class X {}' }];
  assert.ok(validateFabricModProject(unsafe, project.modRoot).errors.some((error) => error.startsWith('FABRIC_MOD_UNSAFE_OR_DUPLICATE_FILE:')));
});
