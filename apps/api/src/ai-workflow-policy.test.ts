import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAIWorkflowSelection } from './ai-workflow-policy.js';

const A = 'a6a0f2c1-4e2c-4b40-a2b4-11a2c1429e55';
const B = 'b7b1f3d2-5f3d-4c51-b3c5-22b3d253af66';

test('single mode requires exactly one connection', () => {
  assert.equal(validateAIWorkflowSelection([A], 'single'), null);
  assert.equal(validateAIWorkflowSelection([A, B], 'single'), 'SINGLE_MODE_REQUIRES_ONE_AGENT');
});

test('parallel mode accepts one or multiple unique connections up to five', () => {
  assert.equal(validateAIWorkflowSelection([A], 'parallel'), null);
  assert.equal(validateAIWorkflowSelection([A, B], 'parallel'), null);
  assert.equal(validateAIWorkflowSelection([A, B, A], 'parallel'), 'INVALID_AI_CONNECTION_SELECTION');
  assert.equal(validateAIWorkflowSelection([A, B, A, B, A, B], 'parallel'), 'INVALID_AI_TEAM_SIZE');
});

test('comparison and team modes require at least two agents', () => {
  assert.equal(validateAIWorkflowSelection([A], 'compare'), 'MULTI_AGENT_MODE_REQUIRES_TWO_AGENTS');
  assert.equal(validateAIWorkflowSelection([A, B], 'compare'), null);
  assert.equal(validateAIWorkflowSelection([A, B], 'team'), null);
});

test('unknown modes and invalid connection identifiers are rejected', () => {
  assert.equal(validateAIWorkflowSelection([A], 'random'), 'INVALID_AI_WORKFLOW_MODE');
  assert.equal(validateAIWorkflowSelection(['not-a-uuid'], 'single'), 'INVALID_AI_CONNECTION_SELECTION');
  assert.equal(validateAIWorkflowSelection([], 'single'), 'INVALID_AI_TEAM_SIZE');
  assert.equal(validateAIWorkflowSelection([A, B, 'c8c2f4e3-6a4e-4d62-c4d6-33c4e364bf77', 'd9d3a5f4-7b5f-4e73-d5e7-44d5f475c088', 'e0e4b6a5-8c60-4f84-86f8-55e6a586d199', 'f1f5c7b6-9d71-4095-9709-66f7b697e2aa'], 'parallel'), 'INVALID_AI_TEAM_SIZE');
});
