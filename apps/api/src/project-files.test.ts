import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProjectPath } from './project-files.js';

test('accepts normal nested project paths', () => {
  assert.equal(normalizeProjectPath('src/main.ts'), 'src/main.ts');
  assert.equal(normalizeProjectPath('.env.example'), '.env.example');
  assert.equal(normalizeProjectPath('assets/models/hero.glb'), 'assets/models/hero.glb');
});

test('normalizes Windows separators before validating', () => {
  assert.equal(normalizeProjectPath('src'+String.fromCharCode(92)+'main.ts'), 'src/main.ts');
});

test('rejects path traversal and absolute paths', () => {
  assert.equal(normalizeProjectPath('../secrets.txt'), null);
  assert.equal(normalizeProjectPath('src/../../secrets.txt'), null);
  assert.equal(normalizeProjectPath('/etc/passwd'), null);
  assert.equal(normalizeProjectPath('C:'+String.fromCharCode(92)+'Windows'+String.fromCharCode(92)+'win.ini'), null);
});

test('rejects workspace control directories and malformed segments', () => {
  assert.equal(normalizeProjectPath('.git/config'), null);
  assert.equal(normalizeProjectPath('node_modules/pkg/index.js'), null);
  assert.equal(normalizeProjectPath('src//main.ts'), null);
  assert.equal(normalizeProjectPath('src/./main.ts'), null);
  assert.equal(normalizeProjectPath('src/'), null);
  assert.equal(normalizeProjectPath('src/a:b.ts'), null);
  assert.equal(normalizeProjectPath(''), null);
});
