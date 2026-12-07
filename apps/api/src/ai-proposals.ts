import { normalizeProjectPath } from './project-files.js';

export type CurrentProjectFile = { path: string; content: string };
export type ProposedFileChange = { path: string; before: string; after: string };
export type ParsedAIProposal = { summary: string; changes: ProposedFileChange[] };

export function parseAIProposal(raw: string, currentFiles: CurrentProjectFile[]): ParsedAIProposal {
  let text = raw.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { throw new Error('AI_PROPOSAL_INVALID_JSON'); }
  if (!value || typeof value !== 'object') throw new Error('AI_PROPOSAL_INVALID_SHAPE');
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.summary !== 'string' || !candidate.summary.trim() || candidate.summary.length > 2000 ||
      !Array.isArray(candidate.changes) || candidate.changes.length < 1 || candidate.changes.length > 5) {
    throw new Error('AI_PROPOSAL_INVALID_SHAPE');
  }
  const byPath = new Map(currentFiles.map((file) => [file.path, file.content]));
  const seen = new Set<string>();
  const changes: ProposedFileChange[] = [];
  let totalBytes = 0;
  for (const item of candidate.changes) {
    if (!item || typeof item !== 'object') throw new Error('AI_PROPOSAL_INVALID_CHANGE');
    const change = item as Record<string, unknown>;
    const path = typeof change.path === 'string' ? normalizeProjectPath(change.path) : null;
    if (!path || path !== change.path || seen.has(path) || !byPath.has(path) ||
        typeof change.content !== 'string' || Buffer.byteLength(change.content, 'utf8') > 200 * 1024) {
      throw new Error('AI_PROPOSAL_INVALID_CHANGE');
    }
    const before = byPath.get(path)!;
    if (before === change.content) throw new Error('AI_PROPOSAL_NO_OP_CHANGE');
    totalBytes += Buffer.byteLength(change.content, 'utf8');
    if (totalBytes > 1024 * 1024) throw new Error('AI_PROPOSAL_SIZE_LIMIT');
    seen.add(path);
    changes.push({ path, before, after: change.content });
  }
  return { summary: candidate.summary.trim(), changes };
}


export type AIProposalAgentInput = {
  connectionId: string;
  ok: boolean;
  provider?: string;
  model?: string;
  message?: { content: string };
  error?: string;
};

export type AIProposalAgentCandidate =
  | { connectionId: string; ok: true; provider?: string; model?: string; proposal: ParsedAIProposal }
  | { connectionId: string; ok: false; provider?: string; model?: string; error: string };

export function parseAIProposalCandidates(
  agents: AIProposalAgentInput[],
  currentFiles: CurrentProjectFile[],
): AIProposalAgentCandidate[] {
  return agents.map((agent): AIProposalAgentCandidate => {
    if (!agent.ok) {
      return {
        connectionId: agent.connectionId,
        ok: false,
        provider: agent.provider,
        model: agent.model,
        error: agent.error || 'AI_AGENT_FAILED',
      };
    }
    try {
      if (!agent.message || typeof agent.message.content !== 'string') {
        throw new Error('AI_PROPOSAL_INVALID_RESPONSE');
      }
      return {
        connectionId: agent.connectionId,
        ok: true,
        provider: agent.provider,
        model: agent.model,
        proposal: parseAIProposal(agent.message.content, currentFiles),
      };
    } catch (error) {
      return {
        connectionId: agent.connectionId,
        ok: false,
        provider: agent.provider,
        model: agent.model,
        error: error instanceof Error ? error.message : 'AI_PROPOSAL_INVALID_RESPONSE',
      };
    }
  });
}
