import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isAllowedApiMutation} from './csrf-origin.js';

const allowed = new Set(['https://paiy-web-production.up.railway.app']);

test('allows an explicitly allowlisted origin even when browser marks it cross-site', () => {
  assert.equal(
    isAllowedApiMutation('https://paiy-web-production.up.railway.app', 'cross-site', allowed),
    true,
  );
});

test('allows an allowlisted same-site browser mutation', () => {
  assert.equal(
    isAllowedApiMutation('https://paiy-web-production.up.railway.app', 'same-site', allowed),
    true,
  );
});

test('rejects an origin that is not allowlisted', () => {
  assert.equal(
    isAllowedApiMutation('https://attacker.example', 'same-site', allowed),
    false,
  );
});

test('rejects origin-less cross-site requests', () => {
  assert.equal(isAllowedApiMutation(undefined, 'cross-site', allowed), false);
});

test('allows trusted non-browser requests without Origin metadata', () => {
  assert.equal(isAllowedApiMutation(undefined, undefined, allowed), true);
});
