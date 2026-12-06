export type AIWorkflowMode = 'single' | 'parallel' | 'compare' | 'team';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateAIWorkflowSelection(connectionIds: readonly string[], mode: string): string | null {
  if (!['single', 'parallel', 'compare', 'team'].includes(mode)) return 'INVALID_AI_WORKFLOW_MODE';
  if (connectionIds.length < 1 || connectionIds.length > 5) return 'INVALID_AI_TEAM_SIZE';
  if (new Set(connectionIds).size !== connectionIds.length || connectionIds.some((id) => !uuidPattern.test(id))) {
    return 'INVALID_AI_CONNECTION_SELECTION';
  }
  if (mode === 'single' && connectionIds.length !== 1) return 'SINGLE_MODE_REQUIRES_ONE_AGENT';
  if ((mode === 'compare' || mode === 'team') && connectionIds.length < 2) {
    return 'MULTI_AGENT_MODE_REQUIRES_TWO_AGENTS';
  }
  return null;
}
