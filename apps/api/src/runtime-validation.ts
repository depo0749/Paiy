import { normalizeProjectPath } from './project-files.js';

export type CodeRuntime = 'node' | 'python';

export function normalizeCodeEntrypoint(runtime: unknown, entrypoint: unknown): string | null {
  if (runtime !== 'node' && runtime !== 'python') return null;
  if (typeof entrypoint !== 'string') return null;
  const safe = normalizeProjectPath(entrypoint);
  if (!safe) return null;
  if (runtime === 'node' && /\.(js|cjs|mjs)$/.test(safe)) return safe;
  if (runtime === 'python' && /\.py$/.test(safe)) return safe;
  return null;
}
