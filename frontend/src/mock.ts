import { catalog } from '../../contracts/catalog.js';
import { ApiError } from './client';
import type { Client, Contract, Receipt } from './types';

// Explicit local development fixture. Production always uses the Forge bridge.
export function createMockClient(): Client {
  const scenario = new URLSearchParams(location.search).get('scenario');
  const issue_key = 'EVO-101';
  const issue_url = 'https://example.atlassian.net/browse/EVO-101';
  let contract: Contract | null = ['unapproved', 'approval-denied'].includes(scenario ?? '')
    ? null : makeContract('a'.repeat(64));
  let stale = scenario === 'stale';
  const requests = new Map<string, Receipt>();

  function makeContract(version: string): Contract {
    return {
      version, issue_key, issue_url, backlog_issue_key: null,
      approved_by: 'demo-reviewer', approved_at: '2026-12-01T08:00:00Z',
      criteria: [
        { id: catalog.criteria.idempotency, source_url: issue_url,
          statement: 'Retrying a billing request with the same key must not charge twice.' },
        { id: catalog.criteria.boundary, source_url: issue_url,
          statement: 'The billing domain must not import its payment provider implementation.' },
      ],
    };
  }
  async function delay() { await new Promise(resolve => setTimeout(resolve, 300)); }
  return {
    async issueKey() { return issue_key; },
    async context() {
      await delay();
      if (scenario === 'denied') throw new ApiError('denied');
      if (scenario === 'unavailable') throw new ApiError('unavailable');
      return { issue_key, issue_url, contract, stale,
        catalog: { ...catalog, revisions: scenario === 'empty' ? [] : catalog.revisions } };
    },
    async approve() {
      await delay();
      if (scenario === 'approval-denied') throw new ApiError('denied');
      contract = makeContract('b'.repeat(64));
      stale = false;
      return contract;
    },
    async request(input) {
      await delay();
      if (scenario === 'request-denied') throw new ApiError('denied');
      if (scenario === 'request-stale' || stale) throw new ApiError('stale_contract');
      if (scenario === 'request-unavailable') throw new ApiError('unavailable');
      if (!catalog.revisions.some(r => r.sha === input.candidate_sha)) throw new ApiError('unsupported_revision');
      if (!requests.has(input.request_id)) requests.set(input.request_id, {
        run_id: crypto.randomUUID(), attempt_id: crypto.randomUUID(), issue_url, status: 'queued',
      });
      return requests.get(input.request_id)!;
    },
  };
}
