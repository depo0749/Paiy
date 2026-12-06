import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress, isSafeCompatibleBaseUrl } from './ai-network.js';

test('rejects loopback, private, link-local and metadata IP addresses', () => {
  for (const address of ['127.0.0.1','10.2.3.4','172.16.0.1','192.168.1.1','169.254.169.254','100.64.0.1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test('rejects reserved and documentation IP ranges', () => {
  for (const address of ['0.0.0.0','192.0.2.10','198.51.100.20','203.0.113.5','224.0.0.1','255.255.255.255']) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test('accepts public unicast IPv4 and IPv6 addresses', () => {
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('1.1.1.1'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
});

test('rejects local, non-HTTPS and non-standard-port compatible endpoints', () => {
  for (const url of [
    'http://api.example.com/v1',
    'https://localhost/v1',
    'https://service.local/v1',
    'https://service.internal/v1',
    'https://user:pass@api.example.com/v1',
    'https://api.example.com:8443/v1',
    'https://api.example.com/v1?redirect=1',
    'https://127.0.0.1/v1',
  ]) assert.equal(isSafeCompatibleBaseUrl(url), false, url);
});

test('accepts HTTPS endpoints using the default TLS port', () => {
  assert.equal(isSafeCompatibleBaseUrl('https://api.example.com/v1'), true);
  assert.equal(isSafeCompatibleBaseUrl('https://api.example.com'), true);
});
