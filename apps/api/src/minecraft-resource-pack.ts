import { normalizeProjectPath } from './project-files.js';
import { PAIY_SWORD_TEXTURE_BASE64 } from './minecraft-fabric.js';
import { buildMinecraftPackZip, type MinecraftArchiveFile, type MinecraftFile } from './minecraft-datapack.js';

export type MinecraftResourcePackOptions = {
  name: string;
  namespace: string;
  description: string;
};
export type MinecraftResourcePackReport = {
  valid: boolean;
  packRoot: string;
  name?: string;
  namespace?: string;
  description?: string;
  checkedFiles: number;
  errors: string[];
  warnings: string[];
};

export const MINECRAFT_RESOURCE_PACK_PROFILE = {
  targetVersion: '26.3',
  resourcePackFormat: [97, 1] as const,
};

const namespacePattern = /^[a-z0-9_.-]{1,64}$/;
const rootPattern = /^minecraft\/resourcepacks\/[a-z0-9_.-]{1,64}_resourcepack$/;
const controlCharacters = /[\u0000-\u001f\u007f]/;
const pngSignature = '89504e470d0a1a0a';

function validText(value: string, min: number, max: number, error: string): string {
  const text = value.trim();
  if (text.length < min || text.length > max || controlCharacters.test(text)) throw new Error(error);
  return text;
}

function starterPackFiles(root: string, namespace: string, name: string, description: string): MinecraftFile[] {
  const packMetadata = {
    pack: {
      description,
      min_format: [...MINECRAFT_RESOURCE_PACK_PROFILE.resourcePackFormat],
      max_format: [...MINECRAFT_RESOURCE_PACK_PROFILE.resourcePackFormat],
    },
  };
  return [
    { path: root + '/pack.mcmeta', content: JSON.stringify(packMetadata, null, 2) + '\n' },
    { path: root + '/assets/' + namespace + '/items/paiy_sword.json', content: JSON.stringify({
      model: { type: 'minecraft:model', model: namespace + ':item/paiy_sword' },
    }, null, 2) + '\n' },
    { path: root + '/assets/' + namespace + '/models/item/paiy_sword.json', content: JSON.stringify({
      parent: 'minecraft:item/handheld',
      textures: { layer0: namespace + ':item/paiy_sword' },
    }, null, 2) + '\n' },
    { path: root + '/assets/' + namespace + '/lang/en_us.json', content: JSON.stringify({
      ['item.' + namespace + '.paiy_sword']: 'Paiy Adventure Sword',
    }, null, 2) + '\n' },
    { path: root + '/assets/' + namespace + '/textures/item/paiy_sword.png.b64', content: PAIY_SWORD_TEXTURE_BASE64 + '\n' },
    { path: root + '/README.md', content: [
      '# ' + name,
      '',
      description,
      '',
      '- Edition: Minecraft Java Edition',
      '- Target version: ' + MINECRAFT_RESOURCE_PACK_PROFILE.targetVersion,
      '- Resource pack format: ' + MINECRAFT_RESOURCE_PACK_PROFILE.resourcePackFormat.join('.'),
      '',
      'This pack contains the Paiy Adventure Sword item definition, handheld model, English display name and 16×16 PNG texture.',
      'The PNG is stored as Base64 text in the project workspace and decoded to binary during ZIP export.',
      '',
    ].join('\n') },
  ];
}

export function createMinecraftResourcePack(options: MinecraftResourcePackOptions): {
  packRoot: string;
  files: MinecraftFile[];
} {
  const name = validText(options.name, 1, 80, 'INVALID_RESOURCE_PACK_NAME');
  const description = validText(options.description, 1, 256, 'INVALID_RESOURCE_PACK_DESCRIPTION');
  const namespace = options.namespace.trim().toLowerCase();
  if (!namespacePattern.test(namespace) || namespace === '.' || namespace === '..') {
    throw new Error('INVALID_RESOURCE_PACK_NAMESPACE');
  }
  const packRoot = 'minecraft/resourcepacks/' + namespace + '_resourcepack';
  return { packRoot, files: starterPackFiles(packRoot, namespace, name, description) };
}

function decodePng(encodedValue: string): Buffer | null {
  const encoded = encodedValue.trim();
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) return null;
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== pngSignature ||
      bytes.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width < 1 || height < 1 || width > 512 || height > 512) return null;
  return bytes;
}

export function validateMinecraftResourcePack(files: MinecraftFile[], packRoot: string): MinecraftResourcePackReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!rootPattern.test(packRoot) || normalizeProjectPath(packRoot) !== packRoot) {
    return { valid: false, packRoot, checkedFiles: 0, errors: ['INVALID_RESOURCE_PACK_ROOT'], warnings };
  }
  const prefix = packRoot + '/';
  const selected = files.filter((file) => file.path.startsWith(prefix));
  const byPath = new Map(selected.map((file) => [file.path, file.content]));
  const metadataText = byPath.get(prefix + 'pack.mcmeta');
  if (!metadataText) {
    return { valid: false, packRoot, checkedFiles: selected.length, errors: ['RESOURCE_PACK_MCMETA_MISSING'], warnings };
  }

  let metadata: Record<string, unknown>;
  try {
    metadata = JSON.parse(metadataText) as Record<string, unknown>;
  } catch {
    return { valid: false, packRoot, checkedFiles: selected.length, errors: ['RESOURCE_PACK_MCMETA_INVALID_JSON'], warnings };
  }
  const pack = metadata.pack && typeof metadata.pack === 'object' ? metadata.pack as Record<string, unknown> : {};
  const description = typeof pack.description === 'string' ? pack.description : '';
  const minFormat = Array.isArray(pack.min_format) ? pack.min_format : [];
  const maxFormat = Array.isArray(pack.max_format) ? pack.max_format : [];
  if (!description || description.length > 256 || controlCharacters.test(description)) errors.push('RESOURCE_PACK_DESCRIPTION_INVALID');
  if (minFormat.length !== 2 || minFormat[0] !== 97 || minFormat[1] !== 1 ||
      maxFormat.length !== 2 || maxFormat[0] !== 97 || maxFormat[1] !== 1) {
    errors.push('RESOURCE_PACK_FORMAT_MISMATCH');
  }

  let totalBytes = 0;
  const seen = new Set<string>();
  for (const file of selected) {
    const safe = normalizeProjectPath(file.path);
    const size = Buffer.byteLength(file.content, 'utf8');
    if (!safe || safe !== file.path || seen.has(file.path)) errors.push('RESOURCE_PACK_UNSAFE_OR_DUPLICATE_FILE:' + file.path.slice(0, 120));
    if (size > 200 * 1024) errors.push('RESOURCE_PACK_FILE_TOO_LARGE:' + file.path.slice(prefix.length));
    totalBytes += size;
    seen.add(file.path);
  }
  if (selected.length > 300 || totalBytes > 5 * 1024 * 1024) errors.push('RESOURCE_PACK_PROJECT_QUOTA_EXCEEDED');

  const namespace = packRoot.slice('minecraft/resourcepacks/'.length, -'_resourcepack'.length);
  const itemPath = prefix + 'assets/' + namespace + '/items/paiy_sword.json';
  const modelPath = prefix + 'assets/' + namespace + '/models/item/paiy_sword.json';
  const languagePath = prefix + 'assets/' + namespace + '/lang/en_us.json';
  const texturePath = prefix + 'assets/' + namespace + '/textures/item/paiy_sword.png.b64';
  for (const path of [itemPath, modelPath, languagePath, texturePath]) {
    if (!byPath.has(path)) errors.push('RESOURCE_PACK_STARTER_ASSET_MISSING:' + path.slice(prefix.length));
  }

  const parseObject = (path: string, code: string): Record<string, unknown> => {
    const text = byPath.get(path);
    if (!text) return {};
    try {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not-object');
      return parsed as Record<string, unknown>;
    } catch {
      errors.push(code);
      return {};
    }
  };
  const item = parseObject(itemPath, 'RESOURCE_PACK_ITEM_JSON_INVALID');
  const model = parseObject(modelPath, 'RESOURCE_PACK_MODEL_JSON_INVALID');
  const language = parseObject(languagePath, 'RESOURCE_PACK_LANGUAGE_JSON_INVALID');
  const itemModel = item.model && typeof item.model === 'object' ? item.model as Record<string, unknown> : {};
  const textures = model.textures && typeof model.textures === 'object' ? model.textures as Record<string, unknown> : {};
  if (itemModel.type !== 'minecraft:model' || itemModel.model !== namespace + ':item/paiy_sword') errors.push('RESOURCE_PACK_ITEM_MODEL_REFERENCE_INVALID');
  if (model.parent !== 'minecraft:item/handheld' || textures.layer0 !== namespace + ':item/paiy_sword') errors.push('RESOURCE_PACK_MODEL_TEXTURE_REFERENCE_INVALID');
  if (typeof language['item.' + namespace + '.paiy_sword'] !== 'string') errors.push('RESOURCE_PACK_ITEM_TRANSLATION_MISSING');
  const texture = byPath.get(texturePath);
  if (texture && !decodePng(texture)) errors.push('RESOURCE_PACK_TEXTURE_PNG_INVALID');
  if (!selected.some((file) => file.path === prefix + 'pack.mcmeta')) errors.push('RESOURCE_PACK_MCMETA_MISSING');
  return {
    valid: errors.length === 0,
    packRoot,
    namespace,
    description,
    checkedFiles: selected.length,
    errors,
    warnings,
  };
}

export function prepareMinecraftResourcePackExport(files: MinecraftFile[], packRoot: string): MinecraftArchiveFile[] {
  const report = validateMinecraftResourcePack(files, packRoot);
  if (!report.valid) throw new Error('RESOURCE_PACK_VALIDATION_FAILED:' + report.errors.join(','));
  const prefix = packRoot + '/';
  const prepared: MinecraftArchiveFile[] = [];
  for (const file of files.filter((item) => item.path.startsWith(prefix))) {
    const relative = file.path.slice(prefix.length);
    if (relative === 'README.md') continue;
    if (relative.endsWith('.png.b64')) {
      const image = decodePng(file.content);
      if (!image) throw new Error('RESOURCE_PACK_TEXTURE_PNG_INVALID');
      prepared.push({ path: file.path.slice(0, -4), content: image });
    } else {
      prepared.push(file);
    }
  }
  return prepared;
}

export function buildMinecraftResourcePackZip(files: MinecraftFile[], packRoot: string): Buffer {
  return buildMinecraftPackZip(prepareMinecraftResourcePackExport(files, packRoot), packRoot);
}
