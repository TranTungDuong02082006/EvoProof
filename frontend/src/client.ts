import type { Client } from './types';

export class ApiError extends Error {
  constructor(public code: string) { super(code); }
}

export const mockMode = import.meta.env.DEV &&
  new URLSearchParams(window.location.search).get('mock') === '1';

export async function createClient(): Promise<Client> {
  if (mockMode) {
    const { createMockClient } = await import('./mock');
    return createMockClient();
  }
  if (window.parent === window) throw new ApiError('missing_issue');
  const { invoke, view } = await import('@forge/bridge');
  await view.theme.enable();
  async function call<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
    const result = await invoke<{ ok: boolean; data: T; error?: { code: string } }>(operation, payload);
    const response = 'body' in result ? result.body : result;
    if (!response.ok) throw new ApiError(response.error?.code ?? 'unavailable');
    return response.data;
  }
  return {
    async issueKey() {
      const context = await view.getContext();
      const key = context.extension.issue?.key;
      if (typeof key !== 'string') throw new ApiError('missing_issue');
      return key;
    },
    context: issue_key => call('context', { issue_key }),
    preview: (issue_key, backlog_issue_key, pull_url) => call('previewContract', { issue_key, backlog_issue_key, pull_url }),
    approve: (issue_key, backlog_issue_key, pull) => call('approveContract', {
      issue_key, confirmed: true, ...(backlog_issue_key ? { backlog_issue_key } : {}), ...pull,
    }),
    request: input => call('request', { ...input }),
    assessment: (issue_key, run_id) => call('assessment', { issue_key, run_id }),
    history: (issue_key, cursor) => call('history', { issue_key, ...(cursor ? { cursor } : {}) }),
    review: (issue_key, run_id, decision, rationale) => call('review', { issue_key, run_id, decision, rationale }),
  };
}
