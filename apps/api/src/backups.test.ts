import test from 'node:test';
import assert from 'node:assert/strict';
import { diffSnapshot } from './backups.js';

test('diffSnapshot returns only changed or missing files and never plans deletions', () => {
  const snapshot = [{ path: 'a.js', content: '1' }, { path: 'b.js', content: '2' }, { path: 'c.js', content: '3' }];
  const current = new Map([['a.js', '1'], ['b.js', 'changed'], ['extra.js', 'x']]);
  assert.deepEqual(diffSnapshot(snapshot, current).map((f) => f.path), ['b.js', 'c.js']);
});
