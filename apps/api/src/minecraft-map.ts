import {
  createMinecraftDatapack,
  validateMinecraftDatapack,
  type MinecraftFile,
  type MinecraftValidationReport,
} from './minecraft-datapack.js';

export type MinecraftMapOptions = {
  name: string;
  namespace: string;
  description: string;
  targetVersion: string;
  dataPackFormat: string;
  layers: string;
  palette: Record<string, string>;
};
export type MinecraftMapProbe = { x: number; y: number; z: number; block: string };
export type MinecraftMapManifest = {
  name: string; namespace: string; functionId: string;
  width: number; depth: number; layerCount: number; probe: MinecraftMapProbe;
  layers: string[][]; palette: Record<string,string>;
};
export type MinecraftMapReport = MinecraftValidationReport & {
  width?: number; depth?: number; layerCount?: number;
  buildCommands?: number; clearCommands?: number;
  functionId?: string; probe?: MinecraftMapProbe;
};

const namespacePattern = /^[a-z0-9_]{1,48}$/;
const paletteKeyPattern = /^[A-Z0-9]$/;
const blockIdPattern = /^minecraft:[a-z0-9_]{1,64}$/;
const maxWidth = 32;
const maxDepth = 32;
const maxLayers = 8;
const maxCommands = 1600;
const maxFunctionBytes = 180 * 1024;

function parseLayers(source: string): string[][] {
  if (typeof source !== 'string' || source.length > 16 * 1024) {
    throw new Error('MINECRAFT_MAP_LAYERS_TOO_LARGE');
  }
  const sections = source.trim().split(/\r?\n\s*\r?\n/).map((section) =>
    section.split(/\r?\n/).map((row) => row.trim()),
  );
  if (!sections.length || sections.length > maxLayers) {
    throw new Error('MINECRAFT_MAP_LAYER_COUNT_INVALID');
  }
  const width = sections[0]?.[0]?.length ?? 0;
  const depth = sections[0]?.length ?? 0;
  if (width < 1 || width > maxWidth || depth < 1 || depth > maxDepth) {
    throw new Error('MINECRAFT_MAP_DIMENSIONS_INVALID');
  }
  for (const layer of sections) {
    if (layer.length !== depth || layer.some((row) => row.length !== width || !/^[A-Z0-9.]+$/.test(row))) {
      throw new Error('MINECRAFT_MAP_LAYER_SHAPE_INVALID');
    }
  }
  return sections;
}

function validatePalette(palette: Record<string, string>): Record<string, string> {
  if (!palette || typeof palette !== 'object' || Array.isArray(palette)) {
    throw new Error('MINECRAFT_MAP_PALETTE_INVALID');
  }
  const entries = Object.entries(palette);
  if (entries.length < 1 || entries.length > 12) throw new Error('MINECRAFT_MAP_PALETTE_SIZE_INVALID');
  const normalized: Record<string, string> = {};
  for (const [key, block] of entries) {
    if (!paletteKeyPattern.test(key) || typeof block !== 'string' || !blockIdPattern.test(block)) {
      throw new Error('MINECRAFT_MAP_PALETTE_ENTRY_INVALID');
    }
    normalized[key] = block;
  }
  return normalized;
}

function runLengthCommands(layers: string[][], palette: Record<string, string>, clear: boolean): string[] {
  const commands: string[] = [];
  for (let layerIndex = 0; layerIndex < layers.length; layerIndex += 1) {
    const layer = layers[layerIndex];
    for (let z = 0; z < layer.length; z += 1) {
      const row = layer[z];
      let x = 0;
      while (x < row.length) {
        const symbol = row[x];
        if (symbol === '.') { x += 1; continue; }
        const start = x;
        x += 1;
        while (x < row.length && (clear ? row[x] !== '.' : row[x] === symbol)) x += 1;
        const worldX = start + 2;
        const worldX2 = x - 1 + 2;
        const worldY = layerIndex - 1;
        const worldZ = z + 2;
        const block = clear ? 'minecraft:air' : palette[symbol];
        commands.push(
          'fill ~' + worldX + ' ~' + worldY + ' ~' + worldZ +
          ' ~' + worldX2 + ' ~' + worldY + ' ~' + worldZ + ' ' + block + ' replace',
        );
        if (commands.length > maxCommands) throw new Error('MINECRAFT_MAP_COMMAND_LIMIT');
      }
    }
  }
  return commands;
}

function findProbe(layers: string[][], palette: Record<string, string>): MinecraftMapProbe {
  for (let y = 0; y < layers.length; y += 1) {
    for (let z = 0; z < layers[y].length; z += 1) {
      const x = layers[y][z].search(/[^.]/);
      if (x >= 0) {
        const symbol = layers[y][z][x];
        return { x: x + 2, y: y - 1, z: z + 2, block: palette[symbol] };
      }
    }
  }
  throw new Error('MINECRAFT_MAP_EMPTY');
}

export function createMinecraftMap(options: MinecraftMapOptions): {
  packRoot: string; files: MinecraftFile[]; manifest: MinecraftMapManifest;
  buildCommands: number; clearCommands: number;
} {
  const name = options.name.trim();
  const namespace = options.namespace.trim().toLowerCase();
  const description = options.description.trim();
  if (!name || name.length > 80 || /[\r\n\u0000-\u001f]/.test(name)) throw new Error('INVALID_DATAPACK_NAME');
  if (!namespacePattern.test(namespace)) throw new Error('MINECRAFT_MAP_NAMESPACE_INVALID');
  const layers = parseLayers(options.layers);
  const palette = validatePalette(options.palette);
  const symbols = new Set(layers.flatMap((layer) => layer.join('').split('')).filter((symbol) => symbol !== '.'));
  if ([...symbols].some((symbol) => !palette[symbol])) throw new Error('MINECRAFT_MAP_PALETTE_SYMBOL_MISSING');
  const probe = findProbe(layers, palette);
  const packNamespace = namespace + '_map';
  const generated = createMinecraftDatapack({
    name, namespace: packNamespace, description,
    targetVersion: options.targetVersion, dataPackFormat: options.dataPackFormat,
  });
  const prefix = generated.packRoot + '/';
  const build = runLengthCommands(layers, palette, false);
  const clear = runLengthCommands(layers, palette, true);
  const buildContent = '# Oyuncunun konumundan iki blok ileriye, ayak hizasindan baslar.\n' + build.join('\n') + '\n';
  const clearContent = '# Yalnizca planin kapladigi hucreleri temizler.\n' + clear.join('\n') + '\n';
  if (Buffer.byteLength(buildContent, 'utf8') > maxFunctionBytes ||
      Buffer.byteLength(clearContent, 'utf8') > maxFunctionBytes) {
    throw new Error('MINECRAFT_MAP_FUNCTION_SIZE_LIMIT');
  }
  const functionId = packNamespace + ':map/build';
  const manifest: MinecraftMapManifest = {
    name, namespace: packNamespace, functionId,
    width: layers[0][0].length, depth: layers[0].length, layerCount: layers.length, probe,
    layers: layers.map((layer) => [...layer]), palette: { ...palette },
  };
  const files = [
    ...generated.files,
    { path: prefix + 'data/' + packNamespace + '/function/map/build.mcfunction', content: buildContent },
    { path: prefix + 'data/' + packNamespace + '/function/map/clear.mcfunction', content: clearContent },
    { path: prefix + 'data/' + packNamespace + '/paiy/map.json', content: JSON.stringify(manifest, null, 2) + '\n' },
    {
      path: prefix + 'README.md',
      content: [
        '# ' + name, '',
        '- Minecraft Java Edition: ' + options.targetVersion,
        '- Data pack format: ' + options.dataPackFormat,
        '- Map size: ' + manifest.width + ' x ' + manifest.depth + ' x ' + manifest.layerCount, '',
        '## Test world placement', '',
        '1. Load this datapack in a disposable/test world.',
        '2. Stand at the desired map origin.',
        '3. Run /function ' + manifest.functionId + ' to place the map two blocks ahead of you.',
        '4. Run /function ' + packNamespace + ':map/clear to clear only the cells written by this plan.', '',
        'A dot (.) leaves the corresponding world block unchanged.', '',
      ].join('\n'),
    },
  ];
  return { packRoot: generated.packRoot, files, manifest, buildCommands: build.length, clearCommands: clear.length };
}

export function validateMinecraftMap(files: MinecraftFile[], packRoot: string): MinecraftMapReport {
  const base = validateMinecraftDatapack(files, packRoot);
  const prefix = packRoot + '/';
  const namespace = packRoot.slice('datapacks/'.length, -'_datapack'.length);
  const mapFile = files.find((file) => file.path === prefix + 'data/' + namespace + '/paiy/map.json');
  const buildFile = files.find((file) => file.path === prefix + 'data/' + namespace + '/function/map/build.mcfunction');
  const clearFile = files.find((file) => file.path === prefix + 'data/' + namespace + '/function/map/clear.mcfunction');
  const errors = [...base.errors];
  let manifest: MinecraftMapManifest | null = null;
  if (!mapFile || !buildFile || !clearFile) {
    errors.push('MINECRAFT_MAP_FILES_MISSING');
  } else {
    try {
      const parsed = JSON.parse(mapFile.content) as MinecraftMapManifest;
      const candidate = parsed as MinecraftMapManifest;
      const layersValid = Array.isArray(candidate?.layers) &&
        candidate.layers.length === candidate.layerCount &&
        candidate.layers.every((layer) => Array.isArray(layer) && layer.length === candidate.depth &&
          layer.every((row) => typeof row === 'string' && row.length === candidate.width && /^[A-Z0-9.]+$/.test(row)));
      let paletteValid = false;
      try { validatePalette(candidate?.palette); paletteValid = true; } catch { paletteValid = false; }
      const usedSymbols = layersValid
        ? new Set(candidate.layers.flatMap((layer) => layer.join('').split('')).filter((symbol) => symbol !== '.'))
        : new Set<string>();
      const paletteComplete = paletteValid && [...usedSymbols].every((symbol) => Boolean(candidate.palette[symbol]));
      const probe = candidate?.probe;
      const probeInBounds = Boolean(probe) &&
        Number.isInteger(probe.x) && probe.x >= 2 && probe.x <= candidate.width + 1 &&
        Number.isInteger(probe.y) && probe.y >= -1 && probe.y <= candidate.layerCount - 2 &&
        Number.isInteger(probe.z) && probe.z >= 2 && probe.z <= candidate.depth + 1;
      const probeSymbol = probeInBounds
        ? candidate.layers[probe.y + 1]?.[probe.z - 2]?.[probe.x - 2]
        : undefined;
      if (!candidate || typeof candidate !== 'object' || candidate.namespace !== namespace ||
          candidate.functionId !== namespace + ':map/build' ||
          !Number.isInteger(candidate.width) || candidate.width < 1 || candidate.width > maxWidth ||
          !Number.isInteger(candidate.depth) || candidate.depth < 1 || candidate.depth > maxDepth ||
          !Number.isInteger(candidate.layerCount) || candidate.layerCount < 1 || candidate.layerCount > maxLayers ||
          !layersValid || !paletteComplete || !probeInBounds ||
          typeof probeSymbol !== 'string' || probeSymbol === '.' ||
          candidate.palette[probeSymbol] !== probe.block || !blockIdPattern.test(probe.block)) {
        errors.push('MINECRAFT_MAP_MANIFEST_INVALID');
      } else {
        manifest = candidate;
      }
        manifest = parsed;
      }
    } catch {
      errors.push('MINECRAFT_MAP_MANIFEST_INVALID_JSON');
    }
  }
  const commandPattern = /^fill ~([0-9]+) ~(-?[0-9]+) ~([0-9]+) ~([0-9]+) ~(-?[0-9]+) ~([0-9]+) (minecraft:[a-z0-9_]+) replace$/;
  const validateCommands = (content: string, label: string) => {
    const lines = content.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith('#'));
    const width = manifest?.width ?? maxWidth;
    const depth = manifest?.depth ?? maxDepth;
    const layers = manifest?.layerCount ?? maxLayers;
    const matches = lines.map((line) => commandPattern.exec(line.trim()));
    const invalid = matches.some((match) => {
      if (!match) return true;
      const [x1,y1,z1,x2,y2,z2] = match.slice(1,7).map(Number);
      return x1 < 2 || x2 < x1 || x2 > width + 1 ||
        z1 !== z2 || z1 < 2 || z1 > depth + 1 ||
        y1 !== y2 || y1 < -1 || y1 > layers - 2;
    });
    if (!lines.length || lines.length > maxCommands || invalid) {
      errors.push('MINECRAFT_MAP_UNSAFE_' + label.toUpperCase() + '_COMMAND');
    }
    if (label === 'build' && manifest && !matches.some((match) => {
      if (!match) return false;
      const [x1,y1,z1,x2,y2,z2] = match.slice(1,7).map(Number);
      const block = match[7];
      const probe = manifest.probe;
      return probe.x >= x1 && probe.x <= x2 && probe.y === y1 && probe.y === y2 &&
        probe.z === z1 && z1 === z2 && block === probe.block;
    })) {
      errors.push('MINECRAFT_MAP_PROBE_COMMAND_MISSING');
    }
  };
  if (buildFile) validateCommands(buildFile.content, 'build');
  if (clearFile) validateCommands(clearFile.content, 'clear');
  return {
    ...base,
    valid: errors.length === 0,
    errors,
    ...(manifest ? {
      width: manifest.width, depth: manifest.depth, layerCount: manifest.layerCount,
      functionId: manifest.functionId, probe: manifest.probe,
      buildCommands: buildFile?.content.split(/\r?\n/).filter((line) => line.startsWith('fill ')).length ?? 0,
      clearCommands: clearFile?.content.split(/\r?\n/).filter((line) => line.startsWith('fill ')).length ?? 0,
    } : {}),
  };
}
