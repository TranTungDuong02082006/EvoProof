export interface PullBinding {
  url: string;
  repository: string;
  pr_number: number;
}
export interface PullTarget extends PullBinding {
  repository_id: number;
  base_sha: string;
  head_sha: string;
  snapshot_digest: string;
}
export interface ScenarioPreview {
  status: 'ready' | 'unsupported_scenario';
  source_url: string;
  scenario_digest?: string;
  excerpt?: string;
}
export type Verdict = 'ready_to_review' | 'request_changes' | 'not_verified' | 'stale';

export interface Contract {
  version: string;
  issue_key: string;
  issue_url: string;
  backlog_issue_key: string | null;
  criteria: { id: string; source_url: string; statement: string }[];
  approved_by: string;
  approved_at: string;
  pull?: PullBinding;
  excerpt?: string;
  check_pack_version?: string;
}

export interface EngineeringContext {
  issue_key: string;
  issue_url: string;
  contract: Contract | null;
  stale: boolean;
  catalog: {
    fixture_id: string;
    check_pack_version: string;
    criteria: Record<string, string>;
    revisions: { name: string; sha: string }[];
  };
}

export interface Receipt {
  run_id: string;
  attempt_id: string;
  issue_url: string;
  status: string;
  pull?: PullTarget;
}

export interface RunInput {
  issue_key: string;
  contract_version: string;
  base_sha?: string;
  candidate_sha?: string;
  expected_head_sha?: string;
  request_id: string;
  type?: 'assessment' | 'stress';
  trial_shas?: [string, string];
}

export type RunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'timed_out';
export type CheckStatus = 'passed' | 'failed' | 'not_verified';
export type Decision = 'approve' | 'request_changes' | 'need_more_evidence';
export type WorkspaceView = 'contract' | 'passport' | 'history' | 'evolution';

export interface ProbeResult {
  command?: string;
  output?: string;
  status: CheckStatus;
  observed: string;
  duration_ms?: number;
}

export interface Evidence extends ProbeResult {
  id: string;
  criterion: string;
  revision_sha: string;
  kind?: string;
  file?: string;
  line?: number;
  witness?: ProbeResult;
  mutated_suite?: ProbeResult;
  trace?: {
    expected: Record<string, unknown>;
    observed: Record<string, unknown>;
    input: { switchProvider?: boolean; payment?: { amount: number }; freshPayment?: { amount: number } };
    ledger: Record<string, unknown>[];
    receipts?: { retry: unknown; fresh: unknown };
  };
}

export interface ReportScope {
  run_id: string;
  attempt_id: string;
  base_sha: string;
  contract_version: string;
  check_pack_version: string;
}

export interface AssessmentReport extends ReportScope {
  pull?: PullTarget;
  fixture_id: string;
  candidate_sha: string;
  checks: Evidence[];
}

export interface StressReport extends ReportScope {
  criterion: string;
  trial_source: string;
  outcome: 'observed' | 'inconclusive';
  trials: { revision_sha: string; changed_modules: string[]; checks: Evidence[] }[];
}

export interface ReviewDecision {
  evidence_digest?: string;
  reviewer: string;
  decision: Decision;
  rationale: string;
  candidate_sha: string;
  contract_version: string;
  recorded_at: string;
}

export interface Assessment {
  run_id: string;
  issue_key: string;
  issue_url: string;
  attempt_id: string;
  type: 'assessment' | 'stress';
  base_sha: string;
  candidate_sha: string;
  contract_version: string;
  check_pack_version: string;
  created_at: string;
  status: RunStatus;
  report: AssessmentReport | StressReport | null;
  error: string | null;
  stale: boolean;
  decision: ReviewDecision | null;
  evidence_status: 'available' | 'not_verified';
  pull?: PullTarget;
  verdict?: Verdict;
  scenario?: { mode?: 'advisory' };
  source_url?: string;
  evidence_digest?: string | null;
  freshness_unavailable?: boolean;
}

export type HistoryItem = Pick<
  Assessment,
  'run_id' | 'type' | 'candidate_sha' | 'contract_version' | 'created_at' | 'stale' | 'status'
>;
export interface HistoryPage {
  items: HistoryItem[];
  cursor: string | null;
}

export interface Client {
  issueKey(): Promise<string>;
  context(issue_key: string): Promise<EngineeringContext>;
  preview?(issue_key: string, backlog_issue_key: string, pull_url: string): Promise<ScenarioPreview>;
  approve(
    issue_key: string,
    backlog_issue_key?: string,
    pull?: { pull_url: string; scenario_digest: string },
  ): Promise<Contract>;
  request(input: RunInput): Promise<Receipt>;
  assessment(issue_key: string, run_id: string): Promise<Assessment>;
  history(issue_key: string, cursor?: string): Promise<HistoryPage>;
  review(issue_key: string, run_id: string, decision: Decision, rationale: string): Promise<ReviewDecision>;
}
