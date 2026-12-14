CREATE TABLE evoproof.installations (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 512),
  enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE evoproof.remote_jobs (
  installation_id text NOT NULL REFERENCES evoproof.installations(id),
  job_id uuid NOT NULL,
  attempt_id text NOT NULL,
  idempotency_key text NOT NULL,
  scope_digest text NOT NULL CHECK (scope_digest ~ '^sha256:[0-9a-f]{64}$'),
  request_digest text NOT NULL CHECK (request_digest ~ '^sha256:[0-9a-f]{64}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 131072),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','timed_out','disabled')),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deadline timestamptz NOT NULL,
  lease_owner text,
  lease_expires_at timestamptz,
  generation integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
  terminal_at timestamptz,
  result_digest text CHECK (result_digest ~ '^sha256:[0-9a-f]{64}$'),
  completed_by text,
  PRIMARY KEY (installation_id, job_id),
  UNIQUE (installation_id, attempt_id),
  UNIQUE (installation_id, idempotency_key),
  CHECK (generation BETWEEN 0 AND max_attempts),
  CHECK (
    (status = 'running' AND generation > 0 AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL AND lease_expires_at <= deadline)
    OR (status <> 'running' AND lease_owner IS NULL AND lease_expires_at IS NULL)
  ),
  CHECK ((terminal_at IS NOT NULL) = (status NOT IN ('queued','running'))),
  CHECK ((result_digest IS NOT NULL) = (status = 'completed')),
  CHECK ((completed_by IS NOT NULL) = (status = 'completed'))
);

CREATE INDEX ready_jobs ON evoproof.remote_jobs (available_at, installation_id, job_id) WHERE status = 'queued';
CREATE INDEX expired_leases ON evoproof.remote_jobs (lease_expires_at, installation_id, job_id) WHERE status = 'running';
CREATE INDEX active_deadlines ON evoproof.remote_jobs (deadline, installation_id, job_id) WHERE status IN ('queued','running');

CREATE TABLE evoproof.job_results (
  installation_id text NOT NULL,
  job_id uuid NOT NULL,
  generation integer NOT NULL CHECK (generation > 0),
  scope_digest text NOT NULL CHECK (scope_digest ~ '^sha256:[0-9a-f]{64}$'),
  result_digest text NOT NULL CHECK (result_digest ~ '^sha256:[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  accepted_at timestamptz NOT NULL,
  acknowledged_at timestamptz,
  PRIMARY KEY (installation_id, job_id),
  FOREIGN KEY (installation_id, job_id) REFERENCES evoproof.remote_jobs (installation_id, job_id),
  CHECK (acknowledged_at IS NULL OR acknowledged_at >= accepted_at)
);

CREATE INDEX accepted_results ON evoproof.job_results (accepted_at, installation_id, job_id);
CREATE INDEX pending_results ON evoproof.job_results (accepted_at, installation_id, job_id) WHERE acknowledged_at IS NULL;

CREATE TABLE evoproof.job_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  installation_id text NOT NULL,
  job_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('claimed','reclaimed','completed','rejected','failed','timed_out','disabled')),
  generation integer NOT NULL CHECK (generation >= 0),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (installation_id, job_id) REFERENCES evoproof.remote_jobs (installation_id, job_id)
);

CREATE INDEX job_event_history ON evoproof.job_events (installation_id, job_id, occurred_at, event_id);
