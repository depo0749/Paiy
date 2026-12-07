import net from 'node:net';

export const MAX_INPUT_CHARS = 4096;
export type TerminalClientMessage =
  | { type: 'input'; data: string }
  | { type: 'resize'; cols: number; rows: number };

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, n));
};

/** Parses a text frame from the browser. Returns null for anything malformed. */
export function parseTerminalMessage(raw: string): TerminalClientMessage | null {
  if (raw.length > MAX_INPUT_CHARS + 64) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  const m = value as Record<string, unknown>;
  if (m.t === 'i' && typeof m.d === 'string' && m.d.length > 0 && m.d.length <= MAX_INPUT_CHARS) {
    return { type: 'input', data: m.d };
  }
  if (m.t === 'r') return { type: 'resize', cols: clamp(m.c, 20, 300, 80), rows: clamp(m.r, 5, 100, 24) };
  return null;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const key = part.slice(0, i).trim();
    let val = part.slice(i + 1).trim();
    try { val = decodeURIComponent(val); } catch { /* keep raw */ }
    if (!(key in out)) out[key] = val;
  }
  return out;
}

/** Browsers always send Origin on WebSocket upgrades; a missing or unknown origin is rejected (cross-site hijacking guard). */
export function isAllowedOrigin(origin: string | undefined, allowed: Set<string>): boolean {
  return typeof origin === 'string' && allowed.has(origin);
}

export function buildUpgradeRequest(host: string, path: string, jsonBody: string): string {
  return [
    'POST ' + path + ' HTTP/1.1',
    'Host: ' + host,
    'Content-Type: application/json',
    'Connection: Upgrade',
    'Upgrade: tcp',
    'Content-Length: ' + Buffer.byteLength(jsonBody),
    '', jsonBody,
  ].join('\r\n');
}

/**
 * Opens a Docker exec stream (hijacked HTTP connection). The returned socket is
 * PAUSED and already contains any bytes that arrived together with the headers;
 * the caller must attach a 'data' listener and call resume().
 */
export async function openHijackedExec(engineUrl: string, path: string, body: object, timeoutMs = 10_000): Promise<net.Socket> {
  const url = new URL(engineUrl);
  if (url.protocol !== 'http:') throw new Error('TERMINAL_ENGINE_HTTP_ONLY');
  const socket = net.connect({ host: url.hostname, port: Number(url.port) || 80 });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  socket.write(buildUpgradeRequest(url.host, path, JSON.stringify(body)));
  return await new Promise<net.Socket>((resolve, reject) => {
    let data = Buffer.alloc(0);
    const fail = (error: Error) => { clearTimeout(timer); socket.destroy(); reject(error); };
    const timer = setTimeout(() => fail(new Error('TERMINAL_HANDSHAKE_TIMEOUT')), timeoutMs);
    const onData = (chunk: Buffer) => {
      data = Buffer.concat([data, chunk]);
      const end = data.indexOf('\r\n\r\n');
      if (end === -1) { if (data.length > 16_384) fail(new Error('TERMINAL_HANDSHAKE_TOO_LARGE')); return; }
      socket.pause();
      socket.off('data', onData);
      socket.off('error', onError);
      clearTimeout(timer);
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(data.subarray(0, end).toString('latin1'))?.[1];
      if (status !== '101' && status !== '200') { socket.destroy(); reject(new Error('TERMINAL_HANDSHAKE_FAILED:' + String(status))); return; }
      const rest = data.subarray(end + 4);
      if (rest.length) socket.unshift(rest);
      resolve(socket);
    };
    const onError = (error: Error) => fail(error);
    socket.on('data', onData);
    socket.once('error', onError);
  });
}
