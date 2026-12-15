import { useState, useEffect, useRef } from 'react';
import { RefreshCw, ArrowRight, LoaderCircle } from 'lucide-react';
import { ApiError } from './client';
import { errorMessage, isPending, stressReport } from './assurance';
import { EmptyState, Identity, StatusBadge } from './ui';
import { Review } from './reviewer';
import { useAssessment } from './use-assessment';
import { HistoryPanel } from './history';
import { Passport } from './passport';
import { Evolution, EvolutionForm } from './evolution';
import type { Client, Contract, EngineeringContext, RunInput, WorkspaceView } from './types';
export interface Props {
  client: Client;
  context: EngineeringContext;
  view: WorkspaceView;
  runId: string | null;
  onOpen: (runId: string, type?: 'assessment' | 'stress') => void;
  onView: (view: WorkspaceView) => void;
  onContract: (contract: Contract) => void;
  onStale: () => void;
}

export function AssuranceWorkspace(props: Props) {
  const { client, context, view, runId, onOpen, onView, onStale } = props;
  const [newEvolution, setNewEvolution] = useState(false);
  const {
    run: data,
    error,
    loading,
    refresh,
  } = useAssessment(
    client,
    context.issue_key,
    view === 'history' || view === 'contract' || (view === 'evolution' && newEvolution) ? null : runId,
  );
  const run = data && {
    ...data,
    stale:
      data.stale ||
      context.stale ||
      data.verdict === 'stale' ||
      data.contract_version !== context.contract?.version,
  };
  const [rerunError, setRerunError] = useState('');
  const [rerunning, setRerunning] = useState(false);
  const pendingRerun = useRef<{ source: string; input: RunInput } | null>(null);
  const [uncertainRerun, setUncertainRerun] = useState(false);
  useEffect(() => {
    setRerunError('');
    setUncertainRerun(false);
    pendingRerun.current = null;
    setNewEvolution(false);
  }, [runId, view]);

  async function rerun() {
    if (!run || (run.stale && !run.pull) || context.stale || rerunning) return;
    setRerunning(true);
    setRerunError('');
    const stress = stressReport(run);
    const input: RunInput = {
      issue_key: run.issue_key,
      ...(run.pull ? {} : { base_sha: run.base_sha, candidate_sha: run.candidate_sha }),
      contract_version: run.pull ? (context.contract?.version ?? run.contract_version) : run.contract_version,
      request_id: crypto.randomUUID(),
      type: run.type,
      ...(stress ? { trial_shas: stress.trials.map((t) => t.revision_sha) as [string, string] } : {}),
    };
    if (!pendingRerun.current || pendingRerun.current.source !== run.run_id)
      pendingRerun.current = { source: run.run_id, input };
    try {
      const receipt = await client.request(pendingRerun.current.input);
      setUncertainRerun(false);
      onOpen(receipt.run_id, run.type);
    } catch (value) {
      setRerunError(errorMessage(value));
      setUncertainRerun(true);
      if (value instanceof ApiError && value.code === 'stale_contract') onStale();
    } finally {
      setRerunning(false);
    }
  }

  if (view === 'history') return <HistoryPanel {...props} />;
  const evolution = view === 'evolution';
  if (evolution && context.contract?.pull && (!runId || newEvolution))
    return (
      <section className="empty">
        <h2>Backlog verification runs with your pull request</h2>
        <p>Your Jira scenario runs alongside current behavior on the latest PR commit.</p>
        <button onClick={() => onView('contract')}>Verify a pull request</button>
      </section>
    );
  if (evolution && (!runId || newEvolution) && !context.contract?.pull) return <EvolutionForm {...props} />;
  if (error)
    return (
      <div role="alert" className="notice error">
        <p>{error}</p>
        <button onClick={refresh}>Retry assessment</button>
        <button onClick={() => onView('history')}>Open history</button>
      </div>
    );
  if (!runId)
    return (
      <EmptyState title="Every decision starts with evidence">
        <p>Open a previous run or request verification for a new candidate.</p>
        <button onClick={() => onView('contract')}>
          Request verification
          <ArrowRight />
        </button>
        <button onClick={() => onView('history')}>Browse history</button>
      </EmptyState>
    );
  if (!run)
    return (
      <p role="status">
        <LoaderCircle className="spin" />
        Loading verification evidence…
      </p>
    );
  const stress = run.type === 'stress';
  if (stress !== evolution)
    return (
      <p>
        <button onClick={() => onOpen(run.run_id, run.type)}>Open {stress ? 'Evolution' : 'Passport'}</button>
      </p>
    );
  const actions = (
    <>
      {stress && (
        <button className="icon" disabled={loading} onClick={refresh} aria-label="Refresh assessment">
          <RefreshCw />
        </button>
      )}
      {(!stress || stressReport(run)) && (
        <button
          disabled={
            rerunning ||
            loading ||
            isPending(run.status) ||
            context.stale ||
            (run.stale && !run.pull) ||
            !!context.contract?.pull !== !!run.pull
          }
          onClick={rerun}
        >
          <RefreshCw />
          {rerunning
            ? 'Submitting…'
            : uncertainRerun
              ? 'Retry request'
              : run.pull
                ? 'Verify latest PR commit'
                : 'Run again'}
        </button>
      )}
      <Review
        key={run.run_id}
        run={run}
        client={client}
        refreshing={loading || rerunning}
        onSaved={refresh}
        onStale={onStale}
      />
    </>
  );
  return (
    <>
      {rerunError && (
        <p role="alert" className="notice error">
          {rerunError}
        </p>
      )}
      {stress ? (
        stressReport(run) && run.evidence_status === 'available' ? (
          <Evolution
            key={run.run_id}
            run={run}
            ctx={context}
            actions={actions}
            onNew={() => setNewEvolution(true)}
          />
        ) : (
          <div className="empty">
            <h1>Evolution Stress Test</h1>
            <StatusBadge status={run.status} />
            <p role="status">
              {isPending(run.status) ? 'Waiting for trial evidence…' : 'Trial evidence unavailable.'}{' '}
              {run.error}
            </p>
            <Identity r={run} />
            {actions}
            <button disabled={isPending(run.status)} onClick={() => setNewEvolution(true)}>
              New comparison
            </button>
          </div>
        )
      ) : (
        <Passport
          key={run.run_id}
          r={run}
          ctx={context}
          go={onView}
          loading={loading}
          refresh={refresh}
          actions={actions}
        />
      )}
    </>
  );
}
