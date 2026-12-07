import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ??= 'postgres://x:x@127.0.0.1:1/x';
process.env.REDIS_URL ??= 'redis://127.0.0.1:1';
process.env.JWT_SECRET = 'j'.repeat(40);
process.env.ENCRYPTION_KEY ??= 'e'.repeat(40);

const { attachTerminalServer } = await import('./terminal.js');
const origin = 'http://localhost:5173';

function upgrade(port: number, path: string, headers: Record<string, string>): Promise<string> {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.write('GET ' + path + ' HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n' +
        Object.entries(headers).map(([k, v]) => k + ': ' + v + '\r\n').join('') + '\r\n');
    });
    let out = '';
    s.on('data', (d) => { out += d.toString(); });
    s.on('close', () => resolve(out.split('\r\n')[0] ?? ''));
    setTimeout(() => { s.destroy(); }, 500);
  });
}

test('terminal upgrade guard rejects bad origin, missing/invalid auth and bad params', async () => {
  const server = http.createServer();
  attachTerminalServer(server, new Set([origin]));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as net.AddressInfo).port;
  const good = jwt.sign({ sub: 'u1' }, process.env.JWT_SECRET!, { issuer: 'paiy-api' });
  const pid = '00000000-0000-0000-0000-0000000000aa';
  const path = '/ws/terminal?projectId=' + pid + '&runtime=node';

  assert.match(await upgrade(port, path, {}), /403/);
  assert.match(await upgrade(port, path, { Origin: 'http://evil.example', Cookie: 'paiy_session=' + good }), /403/);
  assert.match(await upgrade(port, path, { Origin: origin }), /401/);
  assert.match(await upgrade(port, path, { Origin: origin, Cookie: 'paiy_session=garbage' }), /401/);
  const wrongSecret = jwt.sign({ sub: 'u1' }, 'z'.repeat(40), { issuer: 'paiy-api' });
  assert.match(await upgrade(port, path, { Origin: origin, Cookie: 'paiy_session=' + wrongSecret }), /401/);
  assert.match(await upgrade(port, '/ws/terminal?projectId=nope&runtime=node', { Origin: origin, Cookie: 'paiy_session=' + good }), /400/);
  assert.match(await upgrade(port, '/ws/terminal?projectId=' + pid + '&runtime=bash', { Origin: origin, Cookie: 'paiy_session=' + good }), /400/);
  server.close(); server.closeAllConnections?.();
});
