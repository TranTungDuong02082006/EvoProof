-- Roles are shared by databases on the same cluster.
DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['evoproof_request','evoproof_scheduler','evoproof_operator']
  LOOP
    BEGIN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS', role_name);
    EXCEPTION WHEN duplicate_object OR unique_violation THEN
      NULL;
    END;
    IF EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name
        AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreatedb OR rolcreaterole OR rolreplication)
    ) THEN
      RAISE EXCEPTION 'unexpected capabilities for EvoProof role %', role_name;
    END IF;
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA evoproof TO evoproof_request, evoproof_scheduler, evoproof_operator;

ALTER TABLE evoproof.installations ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_installation ON evoproof.installations TO evoproof_request
  USING (id = nullif(current_setting('evoproof.installation_id', true), ''));
CREATE POLICY scheduler_installations ON evoproof.installations TO evoproof_scheduler USING (true);
GRANT SELECT ON evoproof.installations TO evoproof_request, evoproof_scheduler;
CREATE POLICY operator_installations ON evoproof.installations TO evoproof_operator USING (true);
GRANT SELECT, UPDATE (enabled) ON evoproof.installations TO evoproof_operator;

CREATE FUNCTION evoproof.lock_installation_flag() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(OLD.id, 9687));
  RETURN NEW;
END;
$$;
CREATE TRIGGER serialize_installation_flag BEFORE UPDATE OF enabled ON evoproof.installations
  FOR EACH ROW EXECUTE FUNCTION evoproof.lock_installation_flag();

ALTER TABLE evoproof.remote_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_jobs ON evoproof.remote_jobs TO evoproof_request
  USING (installation_id = nullif(current_setting('evoproof.installation_id', true), ''));
CREATE POLICY scheduler_jobs ON evoproof.remote_jobs TO evoproof_scheduler USING (true);
GRANT SELECT ON evoproof.remote_jobs TO evoproof_request, evoproof_scheduler;
GRANT INSERT (installation_id,job_id,attempt_id,idempotency_key,scope_digest,request_digest,snapshot,deadline,max_attempts)
  ON evoproof.remote_jobs TO evoproof_request;
GRANT UPDATE (status,lease_owner,lease_expires_at,generation,terminal_at,result_digest,completed_by)
  ON evoproof.remote_jobs TO evoproof_scheduler;

ALTER TABLE evoproof.job_results ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_results ON evoproof.job_results TO evoproof_request
  USING (installation_id = nullif(current_setting('evoproof.installation_id', true), '')
    AND EXISTS (SELECT 1 FROM evoproof.installations i WHERE i.id = installation_id AND i.enabled));
CREATE POLICY scheduler_results ON evoproof.job_results TO evoproof_scheduler USING (true);
GRANT SELECT ON evoproof.job_results TO evoproof_request, evoproof_scheduler;
GRANT UPDATE (acknowledged_at) ON evoproof.job_results TO evoproof_request;
GRANT INSERT, DELETE ON evoproof.job_results TO evoproof_scheduler;

ALTER TABLE evoproof.job_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_events ON evoproof.job_events TO evoproof_request
  USING (installation_id = nullif(current_setting('evoproof.installation_id', true), ''));
CREATE POLICY scheduler_events ON evoproof.job_events TO evoproof_scheduler USING (true);
GRANT SELECT ON evoproof.job_events TO evoproof_request;
GRANT INSERT ON evoproof.job_events TO evoproof_scheduler;
