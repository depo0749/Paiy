export function isAllowedApiMutation(
  origin: string | undefined,
  fetchSite: string | undefined,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  if (origin && !allowedOrigins.has(origin)) return false;
  if (!origin && fetchSite === 'cross-site') return false;
  return true;
}
