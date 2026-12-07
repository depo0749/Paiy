import test from 'node:test';
import assert from 'node:assert/strict';
import { createTar } from './sandbox-archive.js';

function headerChecksum(header: Buffer): number {
  const copy = Buffer.from(header);
  copy.fill(0x20, 148, 156);
  return copy.reduce((sum, byte) => sum + byte, 0);
}

test('creates valid ustar headers and preserves a file body', () => {
  const source = 'console.log("hello")';
  const archive = createTar([{ path: 'main.js', content: source }]);
  assert.equal(archive.toString('ascii', 0, 7), 'main.js');
  assert.equal(archive.toString('ascii', 257, 263), 'ustar\0');
  const size = Number.parseInt(archive.toString('ascii', 124, 136).replace(/\0.*$/, ''), 8);
  assert.equal(size, Buffer.byteLength(source));
  assert.equal(archive.subarray(512, 512 + size).toString('utf8'), source);
  const storedChecksum = Number.parseInt(archive.toString('ascii', 148, 154), 8);
  assert.equal(storedChecksum, headerChecksum(archive.subarray(0, 512)));
});

test('creates multiple entries and uses the USTAR prefix field for long nested paths', () => {
  const longPrefix = 'longdir/'.repeat(12).slice(0, -1);
  const longPath = longPrefix + '/util.py';
  const archive = createTar([
    { path: 'main.py', content: 'from src.util import value' },
    { path: longPath, content: 'value = 42' },
  ]);
  const firstSize = Number.parseInt(archive.toString('ascii', 124, 136).replace(/\0.*$/, ''), 8);
  const secondOffset = 512 + Math.ceil(firstSize / 512) * 512;
  assert.equal(archive.toString('ascii', secondOffset, secondOffset + 7), 'util.py');
  assert.equal(archive.toString('ascii', secondOffset + 345, secondOffset + 345 + longPrefix.length), longPrefix);
});

test('rejects unsafe archive paths', () => {
  assert.throws(() => createTar([{ path: '../secrets.txt', content: 'x' }]), /INVALID_TAR_ENTRY_PATH/);
});

test('ends the tar stream with two zero blocks', () => {
  const archive = createTar([{ path: 'main.js', content: 'x' }]);
  assert.equal(archive.subarray(archive.length - 1024).every((byte) => byte === 0), true);
});


test('stores uploaded source files as read-only for the sandbox user', () => {
  const archive = createTar([{ path: 'main.js', content: 'console.log("hello")' }]);
  const mode = Number.parseInt(archive.toString('ascii', 100, 108).replace(/\0.*$/, ''), 8);
  assert.equal(mode, 0o444);
});
