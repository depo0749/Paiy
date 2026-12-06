import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';

export type ProviderHttpResult = { status: number; data: unknown };

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const p = address.split('.').map(Number);
    const [a, b] = p;
    if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 0 || b === 2 || b === 168)) return false;
    if (a === 192 && b === 88 && p[2] === 99) return false;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && p[2] === 100))) return false;
    if (a === 203 && b === 0 && p[2] === 113) return false;
    return true;
  }
  if (family === 6) {
    const ip = address.toLowerCase().split('%')[0];
    if (ip.startsWith('::ffff:') || ip === '::' || ip === '::1' ||
        ip.startsWith('fc') || ip.startsWith('fd') || /^fe[89ab]/.test(ip) ||
        ip.startsWith('ff') || ip.startsWith('2001:db8:')) return false;
    // Accept only IPv6 global-unicast space (2000::/3).
    return /^[23]/.test(ip);
  }
  return false;
}

export function isSafeCompatibleBaseUrl(value: string): boolean {
  try {
    const target = new URL(value);
    const host = target.hostname.replace('[', '').replace(']', '').toLowerCase();
    return target.protocol === 'https:' &&
      !target.username &&
      !target.password &&
      !target.search &&
      !target.hash &&
      (target.port === '' || target.port === '443') &&
      !!host &&
      isIP(host) === 0 &&
      host !== 'localhost' &&
      !host.endsWith('.localhost') &&
      !host.endsWith('.local') &&
      !host.endsWith('.internal') &&
      !host.endsWith('.test');
  } catch {
    return false;
  }
}

export async function postCompatibleJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<ProviderHttpResult> {
  if (!isSafeCompatibleBaseUrl(url)) throw new Error('UNSAFE_OPENAI_COMPATIBLE_URL');
  const target = new URL(url);
  const host = target.hostname.replace('[', '').replace(']', '').toLowerCase();
  const addresses = await dnsLookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((address) => !isPublicAddress(address.address))) {
    throw new Error('OPENAI_COMPATIBLE_HOST_MUST_RESOLVE_TO_PUBLIC_IPS');
  }

  // Pin the TLS socket to the checked DNS answer to prevent a second lookup
  // from resolving the hostname to a private address after validation.
  const selected = addresses[0];
  const pinnedLookup = ((_hostname: string, options: unknown, callback: (...args: any[]) => void) => {
    if (options && typeof options === 'object' && 'all' in options && (options as { all?: boolean }).all) {
      callback(null, addresses);
    } else {
      callback(null, selected.address, selected.family);
    }
  }) as LookupFunction;

  return await new Promise<ProviderHttpResult>((resolve, reject) => {
    const request = https.request(target, {
      method: 'POST',
      headers,
      servername: host,
      lookup: pinnedLookup,
      signal: AbortSignal.timeout(90_000),
    }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) {
          request.destroy(new Error('PROVIDER_RESPONSE_TOO_LARGE'));
          return;
        }
        chunks.push(Buffer.from(chunk));
      });
      response.on('end', () => {
        let data: unknown;
        try {
          data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          reject(new Error('INVALID_PROVIDER_JSON_RESPONSE'));
          return;
        }
        resolve({ status: response.statusCode ?? 0, data });
      });
      response.on('error', reject);
    });
    request.on('error', reject);
    request.end(JSON.stringify(body));
  });
}
