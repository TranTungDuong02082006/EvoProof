export interface Contract {
  version: string;
  issue_key: string;
  issue_url: string;
  backlog_issue_key: string | null;
  criteria: { id: string; source_url: string; statement: string }[];
  approved_by: string;
  approved_at: string;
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
}

export interface RunInput {
  issue_key: string;
  contract_version: string;
  base_sha: string;
  candidate_sha: string;
  request_id: string;
  type?: 'assessment' | 'stress';
  trial_shas?: [string, string];
}

export type RunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'timed_out';
export type CheckStatus = 'passed' | 'failed' | 'not_verified';
export type Decision = 'approve' | 'request_changes' | 'need_more_evidence';
export type WorkspaceView = 'contract' | 'passport' | 'history' | 'evolution';

export interface ProbeResult {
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
  command?: string;
  output?: string;
}

export interface ReportScope {
  run_id: string;
  attempt_id: string;
  base_sha: string;
  contract_version: string;
  check_pack_version: string;
}

export interface AssessmentReport extends ReportScope {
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
}

export type HistoryItem = Pick<Assessment, 'run_id' | 'type' | 'candidate_sha' | 'contract_version' | 'created_at' | 'stale' | 'status'>;
export interface HistoryPage { items: HistoryItem[]; cursor: string | null }

export interface Client {
  issueKey(): Promise<string>;
  context(issue_key: string): Promise<EngineeringContext>;
  approve(issue_key: string, backlog_issue_key?: string): Promise<Contract>;
  request(input: RunInput): Promise<Receipt>;
  assessment(issue_key: string, run_id: string): Promise<Assessment>;
  history(issue_key: string, cursor?: string): Promise<HistoryPage>;
  review(issue_key: string, run_id: string, decision: Decision, rationale: string): Promise<ReviewDecision>;
}
