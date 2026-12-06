import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAIProposal } from './ai-proposals.js';

const files = [
  { path: 'src/main.ts', content: 'export const value = 1;\n' },
  { path: 'src/util.ts', content: 'export function sum(a:number,b:number){return a+b;}\n' },
];

test('parses a bounded proposal and snapshots original file contents', () => {
  const parsed = parseAIProposal(JSON.stringify({
    summary: 'Add input validation',
    changes: [{ path: 'src/main.ts', content: 'export const value = 2;\n' }],
  }), files);
  assert.equal(parsed.summary, 'Add input validation');
  assert.equal(parsed.changes[0].before, files[0].content);
  assert.equal(parsed.changes[0].after, 'export const value = 2;\n');
});

test('accepts a fenced JSON response', () => {
  const raw = '```json\n{"summary":"Fix", "changes":[{"path":"src/main.ts","content":"changed"}]}\n```';
  assert.equal(parseAIProposal(raw, files).changes.length, 1);
});

test('rejects invalid JSON, invalid shape and unchanged files', () => {
  assert.throws(() => parseAIProposal('not json', files), /AI_PROPOSAL_INVALID_JSON/);
  assert.throws(() => parseAIProposal('{"summary":"x","changes":[]}', files), /AI_PROPOSAL_INVALID_SHAPE/);
  assert.throws(() => parseAIProposal(JSON.stringify({summary:'No-op',changes:[{path:'src/main.ts',content:files[0].content}]}),files), /AI_PROPOSAL_NO_OP_CHANGE/);
});

test('rejects new, unsafe, duplicate and oversized file changes', () => {
  assert.throws(() => parseAIProposal(JSON.stringify({summary:'new',changes:[{path:'new.ts',content:'x'}]}),files), /AI_PROPOSAL_INVALID_CHANGE/);
  assert.throws(() => parseAIProposal(JSON.stringify({summary:'traversal',changes:[{path:'../secrets',content:'x'}]}),files), /AI_PROPOSAL_INVALID_CHANGE/);
  assert.throws(() => parseAIProposal(JSON.stringify({summary:'dup',changes:[{path:'src/main.ts',content:'a'},{path:'src/main.ts',content:'b'}]}),files), /AI_PROPOSAL_INVALID_CHANGE/);
  assert.throws(() => parseAIProposal(JSON.stringify({summary:'big',changes:[{path:'src/main.ts',content:'x'.repeat(200*1024+1)}]}),files), /AI_PROPOSAL_INVALID_CHANGE/);
});
