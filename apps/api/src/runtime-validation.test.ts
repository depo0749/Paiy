import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCodeEntrypoint } from './runtime-validation.js';

test('accepts Node entrypoints', () => {
  assert.equal(normalizeCodeEntrypoint('node','main.js'),'main.js');
  assert.equal(normalizeCodeEntrypoint('node','src/server.cjs'),'src/server.cjs');
  assert.equal(normalizeCodeEntrypoint('node','scripts/build.mjs'),'scripts/build.mjs');
});

test('accepts Python entrypoints', () => {
  assert.equal(normalizeCodeEntrypoint('python','main.py'),'main.py');
  assert.equal(normalizeCodeEntrypoint('python','src/worker.py'),'src/worker.py');
});

test('rejects invalid runtimes, extensions and unsafe paths', () => {
  for (const [runtime,path] of [
    ['node','main.py'],['python','main.js'],['java','Main.java'],
    ['node','../main.js'],['python','/tmp/main.py'],['node','src/..\\main.js'],
  ] as const) assert.equal(normalizeCodeEntrypoint(runtime,path),null,runtime+':'+path);
});
