export function normalizeProjectPath(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const path = raw.split(String.fromCharCode(92)).join('/');
  if (path.startsWith('/') || path.includes(String.fromCharCode(0))) return null;
  const parts = path.split('/');
  if (parts.some((part) =>
    !part ||
    part === '.' ||
    part === '..' ||
    part.toLowerCase() === '.git' ||
    part.toLowerCase() === 'node_modules' ||
    !/^[A-Za-z0-9._ -]{1,80}$/.test(part)
  )) return null;
  return path;
}
