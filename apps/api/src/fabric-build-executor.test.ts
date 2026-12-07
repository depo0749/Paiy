import test from 'node:test';
import assert from 'node:assert/strict';
import { createTar } from './sandbox-archive.js';

function fakeDockerTar(name: string, content: Buffer): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'ascii');
  header.write(content.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.fill(0x20, 148, 156);
  header.write('0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  const padding = Buffer.alloc((512 - (content.length % 512)) % 512);
  return Buffer.concat([header, content, padding, Buffer.alloc(1024)]);
}

test('project archive creates source entries for the managed Fabric build container', () => {
  const archive = createTar([{ path: 'src/main/java/com/paiy/Example.java', content: 'class Example {}' }]);
  assert.equal(archive.toString('ascii', 257, 263), 'ustar\0');
  assert.equal(archive.toString('ascii', 0, 6), 'src/ma');
});

test('tar archive preserves binary PNG texture bytes without UTF-8 conversion', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0x80]);
  const archive = createTar([{ path: 'assets/paiy_adventure/textures/item/paiy_sword.png', content: png }]);
  const size = Number.parseInt(archive.toString('ascii', 124, 136).replace(/\0.*$/, '').trim(), 8);
  assert.equal(size, png.length);
  assert.deepEqual(archive.subarray(512, 512 + png.length), png);
});

test('build artifact tar fixture has a valid ZIP/JAR signature', () => {
  const payload = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);
  const tar = fakeDockerTar('paiy_mod-1.0.0.jar', payload);
  assert.equal(tar.readUInt32LE(257), 0x61747375);
  assert.equal(tar.subarray(512, 516).toString('hex'), '504b0304');
});
