CREATE TABLE evoproof.publication_failures (
  installation_id text NOT NULL,
  job_id uuid NOT NULL,
  result_digest text NOT NULL CHECK (result_digest ~ '^sha256:[0-9a-f]{64}$'),
  reason text NOT NULL CHECK (reason = 'passport_too_large'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (installation_id, job_id),
  FOREIGN KEY (installation_id, job_id) REFERENCES evoproof.remote_jobs (installation_id, job_id)
);

ALTER TABLE evoproof.publication_failures ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_publication_failures ON evoproof.publication_failures TO evoproof_request
  USING (installation_id = nullif(current_setting('evoproof.installation_id', true), '')
    AND EXISTS (SELECT 1 FROM evoproof.installations i WHERE i.id = installation_id AND i.enabled));
GRANT SELECT ON evoproof.publication_failures TO evoproof_request;
GRANT INSERT (installation_id, job_id, result_digest, reason)
  ON evoproof.publication_failures TO evoproof_request;

CREATE INDEX pending_results_by_installation
  ON evoproof.job_results (installation_id, accepted_at, job_id) WHERE acknowledged_at IS NULL;
DROP INDEX evoproof.pending_results;
