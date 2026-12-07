import { normalizeProjectPath } from './project-files.js';

export type FabricProjectFile = { path: string; content: string };
export type SwordMaterial = 'WOOD' | 'STONE' | 'COPPER' | 'IRON' | 'GOLD' | 'DIAMOND' | 'NETHERITE';
export type FabricSwordOptions = {
  swordMaterial: SwordMaterial;
  swordAttackDamage: number;
  swordAttackSpeed: number;
  swordDurability: number | null;
};
export type FabricProjectOptions = {
  name: string; modId: string; description: string;
  swordMaterial?: SwordMaterial;
  swordAttackDamage?: number;
  swordAttackSpeed?: number;
  swordDurability?: number;
};
export type FabricModMetadata = {
  modId: string; name: string; description: string; version: string; entrypoint: string; modRoot: string;
  sword: FabricSwordOptions;
};
export type FabricValidationReport = {
  valid: boolean; modRoot: string; modId?: string; name?: string; description?: string;
  version?: string; entrypoint?: string; javaFiles: number; resourceFiles: number;
  errors: string[]; warnings: string[]; sword?: FabricSwordOptions;
};

export const FABRIC_PROFILE = {
  minecraftVersion: '26.3',
  javaVersion: 25,
  loaderVersion: '0.20.1',
  loomVersion: '1.19-SNAPSHOT',
  fabricApiVersion: '0.169.0+26.3',
  gradleImage: 'gradle:9.9.3-jdk25-noble',
} as const;

export const PAIY_SWORD_TEXTURE_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAfElEQVR42mNgIBHoOsb/13WM/w/jM5GiuWf9nf/7Ni5gIAv0rL/z//Wn//971t/5P6qZ1ppvLTMjTzMDAwNDQ7D0/1vLzMjT7Kuv8J9sQ3z1Ff7PTDD6T5ZL0DWjh8n/WwW4DbJUlcWpmShDbi0z+2+pKkteoFEc6gwMDACDC34KL2BG9gAAAABJRU5ErkJggg==';

const modIdPattern = /^[a-z][a-z0-9_]{0,63}$/;
const modRootPattern = /^minecraft\/fabric\/[a-z][a-z0-9_]{0,63}$/;
const versionPattern = /^[A-Za-z0-9._+-]{1,32}$/;
const controlCharacters = /[\u0000-\u001f\u007f]/;

const swordMaterials = new Set<SwordMaterial>(['WOOD','STONE','COPPER','IRON','GOLD','DIAMOND','NETHERITE']);
function normalizeSwordOptions(options: FabricProjectOptions): FabricSwordOptions {
  const swordMaterial = options.swordMaterial ?? 'DIAMOND';
  const swordAttackDamage = options.swordAttackDamage ?? 3;
  const swordAttackSpeed = options.swordAttackSpeed ?? -2.4;
  const swordDurability = options.swordDurability ?? null;
  if (!swordMaterials.has(swordMaterial)) throw new Error('INVALID_FABRIC_SWORD_MATERIAL');
  if (!Number.isFinite(swordAttackDamage) || swordAttackDamage < 0 || swordAttackDamage > 20) throw new Error('INVALID_FABRIC_SWORD_ATTACK_DAMAGE');
  if (!Number.isFinite(swordAttackSpeed) || swordAttackSpeed < -4 || swordAttackSpeed > 4) throw new Error('INVALID_FABRIC_SWORD_ATTACK_SPEED');
  if (swordDurability !== null && (!Number.isInteger(swordDurability) || swordDurability < 1 || swordDurability > 100000)) throw new Error('INVALID_FABRIC_SWORD_DURABILITY');
  return { swordMaterial, swordAttackDamage, swordAttackSpeed, swordDurability };
}
function javaFloat(value: number): string {
  return (Number.isInteger(value) ? value.toFixed(1) : String(value)) + 'F';
}

function assertText(value: string, min: number, max: number, error: string): string {
  const text = value.trim();
  if (text.length < min || text.length > max || controlCharacters.test(text)) throw new Error(error);
  return text;
}

function makeSettingsGradle(): string {
  return [
    'pluginManagement {',
    '    repositories {',
    "        maven { url = 'https://maven.fabricmc.net/' }",
    '        gradlePluginPortal()',
    '    }',
    '}',
    '',
  ].join('\n');
}

function makeGradleProperties(modId: string, version = '1.0.0'): string {
  return [
    'org.gradle.jvmargs=-Xmx1024m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8',
    'org.gradle.parallel=false',
    'org.gradle.configuration-cache=false',
    'org.gradle.caching=false',
    '',
    '# Fabric toolchain versions - Minecraft Java 26.3',
    'minecraft_version=' + FABRIC_PROFILE.minecraftVersion,
    'loader_version=' + FABRIC_PROFILE.loaderVersion,
    'loom_version=' + FABRIC_PROFILE.loomVersion,
    'fabric_api_version=' + FABRIC_PROFILE.fabricApiVersion,
    '',
    '# Mod properties',
    'mod_id=' + modId,
    'mod_version=' + version,
    'maven_group=com.paiy.mods',
    'archives_base_name=' + modId,
    '',
  ].join('\n');
}

function makeBuildGradle(modId: string): string {
  return [
    'plugins {',
    "    id 'net.fabricmc.fabric-loom' version '" + FABRIC_PROFILE.loomVersion + "'",
    "    id 'maven-publish'",
    '}',
    '',
    'version = project.mod_version',
    'group = project.maven_group',
    '',
    'base {',
    '    archivesName = project.archives_base_name',
    '}',
    '',
    'repositories {',
    '    // Loom adds the official Minecraft and Fabric repositories.',
    '}',
    '',
    'loom {',
    '    mods {',
    '        "' + modId + '" {',
    '            sourceSet sourceSets.main',
    '        }',
    '    }',
    '}',
    '',
    'dependencies {',
    '    minecraft("com.mojang:minecraft:" + project.minecraft_version)',
    '    implementation("net.fabricmc:fabric-loader:" + project.loader_version)',
    '    implementation("net.fabricmc.fabric-api:fabric-api:" + project.fabric_api_version)',
    '}',
    '',
    'tasks.withType(JavaCompile).configureEach {',
    '    options.release = 25',
    '    // User project annotation processors are not executed by the managed build.',
    '    options.compilerArgs.add("-proc:none")',
    '}',
    '',
    'java {',
    '    withSourcesJar()',
    '    sourceCompatibility = JavaVersion.VERSION_25',
    '    targetCompatibility = JavaVersion.VERSION_25',
    '}',
    '',
  ].join('\n');
}

function makeMetadata(metadata: FabricModMetadata): string {
  return JSON.stringify({
    schemaVersion: 1,
    id: metadata.modId,
    version: metadata.version,
    name: metadata.name,
    description: metadata.description,
    environment: '*',
    entrypoints: { main: [metadata.entrypoint] },
    depends: {
      fabricloader: '>=' + FABRIC_PROFILE.loaderVersion,
      minecraft: '~' + FABRIC_PROFILE.minecraftVersion,
      java: '>=' + FABRIC_PROFILE.javaVersion,
      'fabric-api': '*',
    },
  }, null, 2) + '\n';
}

function makeInitializer(metadata: FabricModMetadata): string {
  const packageName = metadata.entrypoint.slice(0, metadata.entrypoint.lastIndexOf('.'));
  const className = metadata.entrypoint.slice(metadata.entrypoint.lastIndexOf('.') + 1);
  return [
    'package ' + packageName + ';',
    '',
    'import net.fabricmc.api.ModInitializer;',
    'import org.slf4j.Logger;',
    'import org.slf4j.LoggerFactory;',
    '',
    'public final class ' + className + ' implements ModInitializer {',
    '    public static final String MOD_ID = "' + metadata.modId + '";',
    '    private static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);',
    '',
    '    @Override',
    '    public void onInitialize() {',
    '        PaiyItems.initialize();',
    '        LOGGER.info("{} initialized for Minecraft ' + FABRIC_PROFILE.minecraftVersion + '", MOD_ID);',
    '    }',
    '}',
    '',
  ].join('\n');
}

function makeItemRegistry(metadata: FabricModMetadata): string {
  const packageName = metadata.entrypoint.slice(0, metadata.entrypoint.lastIndexOf('.'));
  return [
    'package ' + packageName + ';',
    '',
    'import java.util.function.Function;',
    '',
    'import net.minecraft.core.Registry;',
    'import net.minecraft.core.registries.BuiltInRegistries;',
    'import net.minecraft.core.registries.Registries;',
    'import net.minecraft.resources.Identifier;',
    'import net.minecraft.resources.ResourceKey;',
    'import net.minecraft.world.item.CreativeModeTabs;',
    'import net.minecraft.world.item.Item;',
    'import net.minecraft.world.item.ToolMaterial;',
    '',
    'import net.fabricmc.fabric.api.creativetab.v1.CreativeModeTabEvents;',
    '',
    'public final class PaiyItems {',
    '    private PaiyItems() {}',
    '',
    '    public static final Item PAIY_SWORD = register(',
    '        "paiy_sword",',
    '        Item::new,',
    '        new Item.Properties().sword(ToolMaterial.' + metadata.sword.swordMaterial + ', ' + javaFloat(metadata.sword.swordAttackDamage) + ', ' + javaFloat(metadata.sword.swordAttackSpeed) + ')' + (metadata.sword.swordDurability === null ? '' : '.durability(' + metadata.sword.swordDurability + ')'),
    '    );',
    '',
    '    private static Item register(String path, Function<Item.Properties, Item> factory, Item.Properties properties) {',
    '        ResourceKey<Item> key = ResourceKey.create(Registries.ITEM, Identifier.fromNamespaceAndPath(PaiyMod.MOD_ID, path));',
    '        Item item = factory.apply(properties.setId(key));',
    '        return Registry.register(BuiltInRegistries.ITEM, key, item);',
    '    }',
    '',
    '    public static void initialize() {',
    '        CreativeModeTabEvents.modifyOutputEvent(CreativeModeTabs.COMBAT)',
    '            .register(entries -> entries.accept(PAIY_SWORD));',
    '    }',
    '}',
    '',
  ].join('\n');
}

export function createFabricModProject(options: FabricProjectOptions): {
  modRoot: string; metadata: FabricModMetadata; files: FabricProjectFile[];
} {
  const name = assertText(options.name, 1, 80, 'INVALID_FABRIC_MOD_NAME');
  const description = assertText(options.description, 1, 256, 'INVALID_FABRIC_MOD_DESCRIPTION');
  const modId = options.modId.trim();
  if (!modIdPattern.test(modId)) throw new Error('INVALID_FABRIC_MOD_ID');
  const sword = normalizeSwordOptions(options);

  const modRoot = 'minecraft/fabric/' + modId;
  const packageName = 'com.paiy.mods.' + modId;
  const metadata: FabricModMetadata = {
    modId, name, description, version: '1.0.0',
    entrypoint: packageName + '.PaiyMod', modRoot, sword,
  };
  const javaPath = 'src/main/java/' + packageName.replace(/\./g, '/') + '/PaiyMod.java';
  const files: FabricProjectFile[] = [
    { path: modRoot + '/settings.gradle', content: makeSettingsGradle() },
    { path: modRoot + '/build.gradle', content: makeBuildGradle(modId) },
    { path: modRoot + '/gradle.properties', content: makeGradleProperties(modId) },
    { path: modRoot + '/src/main/resources/fabric.mod.json', content: makeMetadata(metadata) },
    { path: modRoot + '/' + javaPath, content: makeInitializer(metadata) },
    { path: modRoot + '/src/main/java/' + packageName.replace(/\./g, '/') + '/PaiyItems.java', content: makeItemRegistry(metadata) },
    { path: modRoot + '/src/main/resources/paiy/fabric-sword.json', content: JSON.stringify({ item: 'paiy_sword', ...sword }, null, 2) + '\n' },
    { path: modRoot + '/src/main/resources/assets/' + modId + '/items/paiy_sword.json', content: JSON.stringify({ model: { type: 'minecraft:model', model: modId + ':item/paiy_sword' } }, null, 2) + '\n' },
    { path: modRoot + '/src/main/resources/assets/' + modId + '/models/item/paiy_sword.json', content: JSON.stringify({ parent: 'minecraft:item/handheld', textures: { layer0: modId + ':item/paiy_sword' } }, null, 2) + '\n' },
    { path: modRoot + '/src/main/resources/assets/' + modId + '/lang/en_us.json', content: JSON.stringify({ ['item.' + modId + '.paiy_sword']: 'Paiy Adventure Sword' }, null, 2) + '\n' },
    { path: modRoot + '/src/main/resources/assets/' + modId + '/textures/item/paiy_sword.png.b64', content: PAIY_SWORD_TEXTURE_BASE64 + '\n' },
    { path: modRoot + '/README.md', content: [
      '# ' + name,
      '',
      description,
      '',
      '- Minecraft Java Edition: ' + FABRIC_PROFILE.minecraftVersion,
      '- Java: ' + FABRIC_PROFILE.javaVersion,
      '- Fabric Loader: ' + FABRIC_PROFILE.loaderVersion,
      '- Fabric API: ' + FABRIC_PROFILE.fabricApiVersion,
      '- Fabric Loom: ' + FABRIC_PROFILE.loomVersion,
      '- Starter sword: ' + sword.swordMaterial + ', damage +' + sword.swordAttackDamage + ', speed ' + sword.swordAttackSpeed + (sword.swordDurability === null ? '' : ', durability ' + sword.swordDurability),
      '',
      '## Build',
      '',
      'Open this folder in a Java IDE with Gradle support and run gradle build.',
      'The managed Paiy build uses a pinned Gradle/JDK image and a server-owned build script.',
      'It compiles Java sources and packages resources; it does not launch Minecraft.',
      '',
      '## Main entrypoint',
      '',
      metadata.entrypoint,
      '',
    ].join('\n') },
  ];
  return { modRoot, metadata, files };
}

export function validateFabricModProject(files: FabricProjectFile[], modRoot: string): FabricValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!modRootPattern.test(modRoot) || normalizeProjectPath(modRoot) !== modRoot) {
    return { valid: false, modRoot, javaFiles: 0, resourceFiles: 0, errors: ['INVALID_FABRIC_MOD_ROOT'], warnings };
  }
  const prefix = modRoot + '/';
  const selected = files.filter((file) => file.path.startsWith(prefix));
  const byPath = new Map(selected.map((file) => [file.path, file.content]));
  const metadataPath = prefix + 'src/main/resources/fabric.mod.json';
  const metadataText = byPath.get(metadataPath);
  if (!metadataText) {
    const otherMetadata = files.find((file) =>
      /^minecraft\/fabric\/[a-z][a-z0-9_]{0,63}\/src\/main\/resources\/fabric\.mod\.json$/.test(file.path)
    );
    if (otherMetadata) {
      try {
        const other = JSON.parse(otherMetadata.content) as Record<string, unknown>;
        if (typeof other.id === 'string' && other.id !== modRoot.slice('minecraft/fabric/'.length)) {
          return { valid: false, modRoot, modId: other.id, javaFiles: 0, resourceFiles: 0, errors: ['FABRIC_MOD_ID_ROOT_MISMATCH'], warnings };
        }
      } catch {
        // The selected root has no metadata; malformed metadata in another root is not its metadata.
      }
    }
    return { valid: false, modRoot, javaFiles: 0, resourceFiles: 0, errors: ['FABRIC_MOD_METADATA_MISSING'], warnings };
  }

  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(metadataText) as Record<string, unknown>;
  } catch {
    return { valid: false, modRoot, javaFiles: 0, resourceFiles: 0, errors: ['FABRIC_MOD_METADATA_INVALID_JSON'], warnings };
  }
  const modId = typeof raw.id === 'string' ? raw.id : '';
  const name = typeof raw.name === 'string' ? raw.name : '';
  const description = typeof raw.description === 'string' ? raw.description : '';
  const version = typeof raw.version === 'string' ? raw.version : '';
  const mainEntrypoints = raw.entrypoints && typeof raw.entrypoints === 'object'
    ? (raw.entrypoints as Record<string, unknown>).main : undefined;
  const depends = raw.depends && typeof raw.depends === 'object' ? raw.depends as Record<string, unknown> : {};
  if (!modIdPattern.test(modId) || modId !== modRoot.slice('minecraft/fabric/'.length)) errors.push('FABRIC_MOD_ID_ROOT_MISMATCH');
  if (raw.schemaVersion !== 1) errors.push('FABRIC_MOD_SCHEMA_VERSION_UNSUPPORTED');
  if (!name || name.length > 80 || controlCharacters.test(name)) errors.push('FABRIC_MOD_NAME_INVALID');
  if (!description || description.length > 256 || controlCharacters.test(description)) errors.push('FABRIC_MOD_DESCRIPTION_INVALID');
  if (!versionPattern.test(version)) errors.push('FABRIC_MOD_VERSION_INVALID');
  if (!Array.isArray(mainEntrypoints) || mainEntrypoints.length !== 1 ||
      typeof mainEntrypoints[0] !== 'string' ||
      !/^com\.paiy\.mods\.[a-z][a-z0-9_]{0,63}\.PaiyMod$/.test(mainEntrypoints[0])) {
    errors.push('FABRIC_MOD_MAIN_ENTRYPOINT_INVALID');
  }
  if (depends.minecraft !== '~' + FABRIC_PROFILE.minecraftVersion ||
      depends.java !== '>=' + FABRIC_PROFILE.javaVersion ||
      depends.fabricloader !== '>=' + FABRIC_PROFILE.loaderVersion ||
      depends['fabric-api'] !== '*') {
    errors.push('FABRIC_MOD_DEPENDENCY_PROFILE_MISMATCH');
  }

  let javaFiles = 0;
  let resourceFiles = 0;
  let totalBytes = 0;
  const seen = new Set<string>();
  for (const file of selected) {
    const safePath = normalizeProjectPath(file.path);
    if (!safePath || safePath !== file.path || seen.has(file.path) || typeof file.content !== 'string') {
      errors.push('FABRIC_MOD_UNSAFE_OR_DUPLICATE_FILE:' + file.path.slice(0, 120));
      continue;
    }
    seen.add(file.path);
    totalBytes += Buffer.byteLength(file.content, 'utf8');
    if (Buffer.byteLength(file.content, 'utf8') > 200 * 1024) errors.push('FABRIC_MOD_FILE_TOO_LARGE:' + file.path.slice(prefix.length));
    const relative = file.path.slice(prefix.length);
    if (relative.startsWith('src/main/java/') && relative.endsWith('.java')) javaFiles += 1;
    if (relative.startsWith('src/main/resources/')) resourceFiles += 1;
  }
  if (selected.length > 300 || totalBytes > 5 * 1024 * 1024) errors.push('FABRIC_MOD_PROJECT_QUOTA_EXCEEDED');
  if (javaFiles < 1) errors.push('FABRIC_MOD_JAVA_SOURCE_MISSING');
  const swordConfigPath = prefix + 'src/main/resources/paiy/fabric-sword.json';
  let sword: FabricSwordOptions | undefined;
  const swordConfigText = byPath.get(swordConfigPath);
  if (!swordConfigText) {
    errors.push('FABRIC_MOD_SWORD_CONFIG_MISSING');
  } else {
    try {
      const rawSword = JSON.parse(swordConfigText) as Record<string, unknown>;
      const material = rawSword.swordMaterial;
      const damage = rawSword.swordAttackDamage;
      const speed = rawSword.swordAttackSpeed;
      const durability = rawSword.swordDurability;
      const materialValid = typeof material === 'string' && swordMaterials.has(material as SwordMaterial);
      const damageValid = typeof damage === 'number' && Number.isFinite(damage) && damage >= 0 && damage <= 20;
      const speedValid = typeof speed === 'number' && Number.isFinite(speed) && speed >= -4 && speed <= 4;
      const durabilityValid = durability === null || (typeof durability === 'number' && Number.isInteger(durability) && durability >= 1 && durability <= 100000);
      if (rawSword.item !== 'paiy_sword' || !materialValid || !damageValid || !speedValid || !durabilityValid) {
        errors.push('FABRIC_MOD_SWORD_CONFIG_INVALID');
      } else {
        sword = {
          swordMaterial: material as SwordMaterial,
          swordAttackDamage: damage as number,
          swordAttackSpeed: speed as number,
          swordDurability: durability as number | null,
        };
      }
    } catch {
      errors.push('FABRIC_MOD_SWORD_CONFIG_INVALID_JSON');
    }
  }
  const requiredAssets = [
    prefix + 'src/main/resources/assets/' + modId + '/items/paiy_sword.json',
    prefix + 'src/main/resources/assets/' + modId + '/models/item/paiy_sword.json',
    { path: modRoot + '/src/main/resources/assets/' + modId + '/lang/en_us.json', content: JSON.stringify({ ['item.' + modId + '.paiy_sword']: 'Paiy Adventure Sword' }, null, 2) + '\n' },
    { path: modRoot + '/src/main/resources/assets/' + modId + '/textures/item/paiy_sword.png.b64', content: PAIY_SWORD_TEXTURE_BASE64 + '\n' },
  ];
  for (const assetPath of requiredAssets) if (!byPath.has(assetPath)) errors.push('FABRIC_MOD_STARTER_SWORD_ASSET_MISSING:' + assetPath.slice(prefix.length));
  if (Array.isArray(mainEntrypoints) && typeof mainEntrypoints[0] === 'string') {
    const mainFile = prefix + 'src/main/java/' + mainEntrypoints[0].replace(/\./g, '/') + '.java';
    if (!byPath.has(mainFile)) errors.push('FABRIC_MOD_MAIN_SOURCE_MISSING');
  }
  if (!byPath.has(prefix + 'build.gradle') || !byPath.has(prefix + 'settings.gradle') ||
      !byPath.has(prefix + 'gradle.properties')) warnings.push('FABRIC_MOD_GRADLE_TEMPLATE_INCOMPLETE');

  const entrypoint = Array.isArray(mainEntrypoints) && typeof mainEntrypoints[0] === 'string'
    ? mainEntrypoints[0] : undefined;
  return {
    valid: errors.length === 0, modRoot, modId, name, description, version,
    entrypoint,
    javaFiles, resourceFiles, errors, warnings, sword,
  };
}

export function prepareManagedFabricBuild(files: FabricProjectFile[], modRoot: string): {
  metadata: FabricModMetadata; files: Array<{ path: string; content: string | Buffer }>;
} {
  const report = validateFabricModProject(files, modRoot);
  if (!report.valid || !report.modId || !report.name || !report.description || !report.version || !report.entrypoint) {
    throw new Error('FABRIC_PROJECT_INVALID:' + report.errors.join(','));
  }
  const prefix = modRoot + '/';
  const metadata: FabricModMetadata = {
    modId: report.modId, name: report.name, description: report.description,
    version: report.version, entrypoint: report.entrypoint, modRoot, sword: report.sword!,
  };
  const packageName = metadata.entrypoint.slice(0, metadata.entrypoint.lastIndexOf('.'));
  const managedItemPath = 'src/main/java/' + packageName.replace(/\\./g, '/') + '/PaiyItems.java';
  const buildFiles: Array<{ path: string; content: string | Buffer }> = [
    { path: 'settings.gradle', content: makeSettingsGradle() },
    { path: 'build.gradle', content: makeBuildGradle(metadata.modId) },
    { path: 'gradle.properties', content: makeGradleProperties(metadata.modId, metadata.version) },
    { path: 'src/main/resources/fabric.mod.json', content: makeMetadata(metadata) },
    { path: managedItemPath, content: makeItemRegistry(metadata) },
  ];
  for (const file of files) {
    if (!file.path.startsWith(prefix)) continue;
    const relative = file.path.slice(prefix.length);
    if (relative.startsWith('src/main/java/') && relative.endsWith('.java') && relative !== managedItemPath) {
      buildFiles.push({ path: relative, content: file.content });
    } else if (relative.startsWith('src/main/resources/') && relative !== 'src/main/resources/fabric.mod.json' && !relative.endsWith('.png.b64')) {
      buildFiles.push({ path: relative, content: file.content });
    }
  }
  for (const file of files) {
    if (!file.path.startsWith(prefix) || !file.path.endsWith('.png.b64')) continue;
    const relative = file.path.slice(prefix.length);
    const encoded = file.content.trim();
    if (!/^src\/main\/resources\/assets\/[a-z][a-z0-9_]{0,63}\/textures\/item\/[a-z0-9_]+\.png\.b64$/.test(relative) ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
      throw new Error('FABRIC_TEXTURE_BASE64_INVALID');
    }
    const image = Buffer.from(encoded, 'base64');
    if (image.length < 24 || image.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        image.toString('ascii', 12, 16) !== 'IHDR') {
      throw new Error('FABRIC_TEXTURE_PNG_INVALID');
    }
    const width = image.readUInt32BE(16);
    const height = image.readUInt32BE(20);
    if (width < 1 || height < 1 || width > 512 || height > 512) throw new Error('FABRIC_TEXTURE_DIMENSIONS_INVALID');
    buildFiles.push({ path: relative.slice(0, -4), content: image });
  }
  const bytes = buildFiles.reduce((sum, file) => sum + (Buffer.isBuffer(file.content) ? file.content.length : Buffer.byteLength(file.content, 'utf8')), 0);
  if (buildFiles.length > 300 || bytes > 5 * 1024 * 1024) throw new Error('FABRIC_BUILD_WORKSPACE_QUOTA_EXCEEDED');
  return { metadata, files: buildFiles };
}
