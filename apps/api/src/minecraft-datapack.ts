import { normalizeProjectPath } from './project-files.js';

export type MinecraftFile = { path: string; content: string };
export type MinecraftDatapackOptions = {
  name: string;
  namespace: string;
  description: string;
  targetVersion: string;
  dataPackFormat: string;
};
export type MinecraftValidationReport = {
  valid: boolean;
  packRoot: string;
  checkedFiles: number;
  errors: string[];
  warnings: string[];
  targetVersion?: string;
  minFormat?: [number, number];
  maxFormat?: [number, number];
};

const namespacePattern = /^[a-z0-9_.-]{1,64}$/;
const packRootPattern = /^datapacks\/[a-z0-9_.-]{1,64}_datapack$/;

function parseFormat(value: unknown): [number, number] | null {
  if (Array.isArray(value) && value.length === 2 &&
      Number.isSafeInteger(value[0]) && Number(value[0]) >= 0 &&
      Number.isSafeInteger(value[1]) && Number(value[1]) >= 0) {
    return [Number(value[0]), Number(value[1])];
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return [value, 0];
  return null;
}

function compareFormat(a: [number, number], b: [number, number]): number {
  return a[0] === b[0] ? a[1] - b[1] : a[0] - b[0];
}

export function createMinecraftDatapack(options: MinecraftDatapackOptions): {
  packRoot: string;
  files: MinecraftFile[];
} {
  const name = options.name.trim();
  const namespace = options.namespace.trim();
  const description = options.description.trim();
  const targetVersion = options.targetVersion.trim();
  const formatText = options.dataPackFormat.trim();
  if (!name || name.length > 80 || /[\r\n\u0000-\u001f]/.test(name)) throw new Error('INVALID_DATAPACK_NAME');
  if (!namespacePattern.test(namespace) || namespace === '.' || namespace === '..' || namespace === 'minecraft') throw new Error('INVALID_DATAPACK_NAMESPACE');
  if (!description || description.length > 256 || /[\r\n\u0000-\u001f]/.test(description)) throw new Error('INVALID_DATAPACK_DESCRIPTION');
  if (!/^[A-Za-z0-9._+-]{1,32}$/.test(targetVersion)) throw new Error('INVALID_MINECRAFT_VERSION');
  if (!/^\d+(?:\.\d+)?$/.test(formatText)) throw new Error('INVALID_DATAPACK_FORMAT');
  const pieces = formatText.split('.');
  const format: [number, number] = [Number(pieces[0]), Number(pieces[1] ?? 0)];
  if (!format.every((part) => Number.isSafeInteger(part) && part >= 0 && part <= 1_000_000)) {
    throw new Error('INVALID_DATAPACK_FORMAT');
  }
  const packRoot = 'datapacks/' + namespace + '_datapack';
  const metadata = { pack: { description, min_format: format, max_format: format } };
  const loadMessage = JSON.stringify({ text: '[' + name + '] Veri paketi yüklendi.', color: 'green' });
  const files: MinecraftFile[] = [
    { path: packRoot + '/pack.mcmeta', content: JSON.stringify(metadata, null, 2) + '\n' },
    { path: packRoot + '/data/' + namespace + '/function/load.mcfunction', content: '# /reload komutunda çalışır.\ntellraw @a ' + loadMessage + '\n' },
    { path: packRoot + '/data/' + namespace + '/function/tick.mcfunction', content: '# Her oyun tickinde çalışır.\n' },
    { path: packRoot + '/data/' + namespace + '/function/hello.mcfunction', content: 'say Merhaba! ' + name.replace(/["\\]/g, '') + ' hazır.\n' },
    { path: packRoot + '/data/minecraft/tags/function/load.json', content: JSON.stringify({ values: [namespace + ':load'] }, null, 2) + '\n' },
    { path: packRoot + '/data/minecraft/tags/function/tick.json', content: JSON.stringify({ values: [namespace + ':tick'] }, null, 2) + '\n' },
    { path: packRoot + '/README.md', content:
      '# ' + name + '\n\n' +
      '- Minecraft Java Edition: ' + targetVersion + '\n' +
      '- Data pack format: ' + format.join('.') + '\n' +
      '- Namespace: ' + namespace + '\n\n' +
      '## Kullanım\n\n' +
      '1. Bu klasörün ZIP çıktısını dünyanın datapacks klasörüne yerleştir.\n' +
      '2. Oyunda /reload çalıştır.\n' +
      '3. Örnek fonksiyonu /function ' + namespace + ':hello ile dene.\n\n' +
      'Fonksiyon dosyaları data/' + namespace + '/function altındadır. ' +
      'Paket formatını Minecraft sürümüne göre doğrula.\n'
    },
  ];
  return { packRoot, files };
}

export function validateMinecraftDatapack(files: MinecraftFile[], packRoot: string): MinecraftValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!packRootPattern.test(packRoot) || normalizeProjectPath(packRoot) !== packRoot) {
    return { valid: false, packRoot, checkedFiles: 0, errors: ['INVALID_DATAPACK_ROOT'], warnings };
  }
  const prefix = packRoot + '/';
  const packFiles = files.filter((file) => file.path.startsWith(prefix));
  const byPath = new Map(packFiles.map((file) => [file.path, file.content]));
  const metadataPath = prefix + 'pack.mcmeta';
  const metadataText = byPath.get(metadataPath);
  if (metadataText === undefined) {
    errors.push('MISSING_PACK_MCMETA');
    return { valid: false, packRoot, checkedFiles: packFiles.length, errors, warnings };
  }

  let targetVersion: string | undefined;
  let minFormat: [number, number] | undefined;
  let maxFormat: [number, number] | undefined;
  try {
    const metadata = JSON.parse(metadataText) as Record<string, unknown>;
    const pack = metadata && typeof metadata === 'object' ? metadata.pack as Record<string, unknown> : undefined;
    if (!pack || typeof pack !== 'object') {
      errors.push('PACK_METADATA_OBJECT_MISSING');
    } else {
      if (!(typeof pack.description === 'string' ||
          (pack.description !== null && typeof pack.description === 'object'))) {
        errors.push('PACK_DESCRIPTION_MISSING');
      }
      const legacy = pack.pack_format;
      const min = parseFormat(pack.min_format ?? legacy);
      const max = parseFormat(pack.max_format ?? legacy);
      if (!min) errors.push('INVALID_MIN_PACK_FORMAT');
      else minFormat = min;
      if (!max) errors.push('INVALID_MAX_PACK_FORMAT');
      else maxFormat = max;
      if (min && max && compareFormat(min, max) > 0) errors.push('PACK_FORMAT_RANGE_REVERSED');
    }
  } catch {
    errors.push('PACK_MCMETA_INVALID_JSON');
  }

  const readme = byPath.get(prefix + 'README.md');
  if (readme) {
    const match = readme.match(/^- Minecraft Java Edition:\s*(.+)$/m);
    targetVersion = match?.[1]?.trim();
    if (!targetVersion) warnings.push('MINECRAFT_TARGET_VERSION_NOT_DECLARED');
  } else {
    warnings.push('README_MISSING');
  }

  const functionFiles = new Map<string, string>();
  for (const file of packFiles) {
    const safePath = normalizeProjectPath(file.path);
    if (!safePath || safePath !== file.path) {
      errors.push('UNSAFE_PACK_PATH:' + file.path.slice(0, 120));
      continue;
    }
    if (file.path.endsWith('.json')) {
      try { JSON.parse(file.content); }
      catch { errors.push('INVALID_JSON:' + file.path.slice(prefix.length)); }
    }
    const relative = file.path.slice(prefix.length);
    const functionMatch = relative.match(/^data\/([a-z0-9_.-]+)\/functions?\/(.+)\.mcfunction$/);
    if (functionMatch) {
      functionFiles.set(functionMatch[1] + ':' + functionMatch[2], file.content);
      const lines = file.content.split(/\r?\n/);
      for (let index = 0; index < lines.length; index += 1) {
        const command = lines[index].trim();
        if (command.startsWith('/')) errors.push('FUNCTION_COMMAND_HAS_LEADING_SLASH:' + relative + ':' + (index + 1));
      }
    }
  }

  const tags = packFiles.filter((file) => /\/data\/[^/]+\/tags\/functions?\/[^/]+\.json$/.test(file.path));
  for (const tagFile of tags) {
    let tag: Record<string, unknown>;
    try { tag = JSON.parse(tagFile.content) as Record<string, unknown>; }
    catch { continue; }
    if (!Array.isArray(tag.values)) {
      errors.push('FUNCTION_TAG_VALUES_MISSING:' + tagFile.path.slice(prefix.length));
      continue;
    }
    for (const value of tag.values) {
      if (typeof value !== 'string') {
        errors.push('FUNCTION_TAG_VALUE_NOT_STRING:' + tagFile.path.slice(prefix.length));
        continue;
      }
      if (value.startsWith('#') || value.startsWith('minecraft:')) continue;
      const separator = value.indexOf(':');
      if (separator <= 0) {
        errors.push('FUNCTION_TAG_INVALID_ID:' + value);
        continue;
      }
      if (!functionFiles.has(value)) errors.push('FUNCTION_TAG_TARGET_MISSING:' + value);
    }
  }

  if (!tags.some((file) => file.path.endsWith('/load.json'))) warnings.push('LOAD_TAG_MISSING');
  if (!tags.some((file) => file.path.endsWith('/tick.json'))) warnings.push('TICK_TAG_MISSING');
  if (!functionFiles.size) warnings.push('NO_FUNCTIONS_FOUND');
  return {
    valid: errors.length === 0,
    packRoot,
    checkedFiles: packFiles.length,
    errors,
    warnings,
    targetVersion,
    minFormat,
    maxFormat,
  };
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  crcTable[n] = value >>> 0;
}
function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)) >>> 0;
  return (crc ^ 0xffffffff) >>> 0;
}

export type MinecraftArchiveFile = { path: string; content: string | Buffer };

export function buildMinecraftPackZip(files: MinecraftArchiveFile[], packRoot: string): Buffer {
  if (!normalizeProjectPath(packRoot) || normalizeProjectPath(packRoot) !== packRoot) throw new Error('INVALID_MINECRAFT_PACK_ROOT');
  const prefix = packRoot + '/';
  const selected = files.filter((file) => file.path.startsWith(prefix)).sort((a, b) => a.path.localeCompare(b.path));
  if (!selected.some((file) => file.path === prefix + 'pack.mcmeta')) throw new Error('MISSING_PACK_MCMETA');
  if (!selected.length || selected.length > 300) throw new Error('MINECRAFT_PACK_FILE_COUNT_LIMIT');
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  for (const file of selected) {
    const relativePath = file.path.slice(prefix.length);
    if (!normalizeProjectPath(relativePath)) throw new Error('INVALID_MINECRAFT_PACK_ZIP_PATH');
    const name = Buffer.from(relativePath, 'utf8');
    const data = Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content, 'utf8');
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, name);
    localOffset += local.length + name.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(selected.length, 8);
  end.writeUInt16LE(selected.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

export function buildMinecraftDatapackZip(files: MinecraftFile[], packRoot: string): Buffer {
  if (!packRootPattern.test(packRoot) || normalizeProjectPath(packRoot) !== packRoot) throw new Error('INVALID_DATAPACK_ROOT');
  return buildMinecraftPackZip(files, packRoot);
}
