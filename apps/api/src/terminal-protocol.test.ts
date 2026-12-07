import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { buildUpgradeRequest, isAllowedOrigin, openHijackedExec, parseCookies, parseTerminalMessage } from './terminal-protocol.js';

test('parseTerminalMessage accepts input and clamps resize', () => {
  assert.deepEqual(parseTerminalMessage('{"t":"i","d":"ls\\n"}'), { type: 'input', data: 'ls\n' });
  assert.deepEqual(parseTerminalMessage('{"t":"r","c":9999,"r":1}'), { type: 'resize', cols: 300, rows: 5 });
  assert.deepEqual(parseTerminalMessage('{"t":"r","c":"x"}'), { type: 'resize', cols: 80, rows: 24 });
});

test('parseTerminalMessage rejects malformed, empty and oversized frames', () => {
  for (const raw of ['nope', '[]', '{"t":"i"}', '{"t":"i","d":""}', '{"t":"x"}', '{"t":"i","d":"' + 'a'.repeat(5000) + '"}']) {
    assert.equal(parseTerminalMessage(raw), null, raw.slice(0, 30));
  }
});

test('origin and cookie helpers', () => {
  const allowed = new Set(['http://localhost:5173']);
  assert.equal(isAllowedOrigin('http://localhost:5173', allowed), true);
  assert.equal(isAllowedOrigin('http://evil.example', allowed), false);
  assert.equal(isAllowedOrigin(undefined, allowed), false);
  assert.equal(parseCookies('a=1; paiy_session=tok%20en; paiy_session=second').paiy_session, 'tok en');
  assert.deepEqual(parseCookies(undefined), {});
});

test('upgrade request has Upgrade headers and correct content length', () => {
  const req = buildUpgradeRequest('engine:2375', '/v1.45/exec/abc/start', '{"Tty":true}');
  assert.match(req, /^POST \/v1\.45\/exec\/abc\/start HTTP\/1\.1\r\n/);
  assert.match(req, /Upgrade: tcp\r\n/);
  assert.match(req, /Content-Length: 12\r\n/);
});

function fakeEngine(onConn: (s: net.Socket) => void): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const server = net.createServer(onConn);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      resolve({ url: 'http://127.0.0.1:' + port, close: () => server.close() });
    });
  });
}

test('openHijackedExec performs handshake, keeps bytes sent with headers, and streams both ways', async () => {
  const engine = await fakeEngine((s) => {
    let got = '';
    s.on('data', (d) => {
      got += d.toString();
      if (got.includes('\r\n\r\n{"Tty":true}')) {
        s.write('HTTP/1.1 101 UPGRADED\r\nContent-Type: application/vnd.docker.raw-stream\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n$ ');
        got = '\0';
      } else if (got.startsWith('\0') || !got.includes('POST')) {
        s.write('echo:' + d.toString());
      }
    });
  });
  const socket = await openHijackedExec(engine.url, '/v1.45/exec/1/start', { Tty: true });
  const chunks: string[] = [];
  socket.on('data', (d) => chunks.push(d.toString()));
  socket.resume();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(chunks.join(''), '$ ');
  socket.write('ls');
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(chunks.join('').includes('echo:ls'));
  socket.destroy(); engine.close();
});

test('openHijackedExec rejects non-101 responses and non-http engines', async () => {
  const engine = await fakeEngine((s) => { s.once('data', () => s.end('HTTP/1.1 404 Not Found\r\n\r\nno such exec')); });
  await assert.rejects(openHijackedExec(engine.url, '/x', {}), /TERMINAL_HANDSHAKE_FAILED:404/);
  engine.close();
  await assert.rejects(openHijackedExec('https://engine:2376', '/x', {}), /TERMINAL_ENGINE_HTTP_ONLY/);
});

test('openHijackedExec times out when the engine never answers', async () => {
  const engine = await fakeEngine(() => undefined);
  await assert.rejects(openHijackedExec(engine.url, '/x', {}, 150), /TERMINAL_HANDSHAKE_TIMEOUT/);
  engine.close();
});
