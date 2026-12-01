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
}

export interface Client {
  issueKey(): Promise<string>;
  context(issue_key: string): Promise<EngineeringContext>;
  approve(issue_key: string, backlog_issue_key?: string): Promise<Contract>;
  request(input: RunInput): Promise<Receipt>;
}
