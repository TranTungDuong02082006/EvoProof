import { Fragment, useEffect, useRef, useState } from 'react';
import { ChevronRight, ArrowRight, GitCompareArrows, History, LoaderCircle, RefreshCw } from 'lucide-react';
import { assessmentReport, checkTitle, comparisonProblem, errorMessage } from './assurance';
import { useAssessment } from './use-assessment';
import { StatusBadge, PanelHeader, EmptyState, Identity, Hash, revision as revisionName, stamp } from './ui';
import type { Client, EngineeringContext, HistoryItem } from './types';
import type { Props } from './workspace';
function RunComparison({
  leftId,
  rightId,
  client,
  context,
  onOpen,
}: {
  leftId: string;
  rightId: string;
  client: Client;
  context: EngineeringContext;
  onOpen: Props['onOpen'];
}) {
  const [expanded, expand] = useState('');
  const left = useAssessment(client, context.issue_key, leftId);
  const right = useAssessment(client, context.issue_key, rightId);
  const error = left.error || right.error;
  const problem = left.run && right.run ? comparisonProblem(left.run, right.run) : null;
  const a = left.run && assessmentReport(left.run);
  const b = right.run && assessmentReport(right.run);
  const ids = [...new Set([...(a?.checks.map((c) => c.id) ?? []), ...(b?.checks.map((c) => c.id) ?? [])])];
  const pairs = ids.map((id) => ({
    id,
    first: a?.checks.find((c) => c.id === id),
    second: b?.checks.find((c) => c.id === id),
  }));
  const comparable = pairs.filter((p) => p.first && p.second && p.first.criterion === p.second.criterion);
  const changed = comparable.filter((p) => p.first!.status !== p.second!.status).length;
  return (
    <section className="card" aria-label="Run comparison">
      <PanelHeader
        eyebrow="Before & after"
        title="Revision comparison"
        icon={<GitCompareArrows size={21} />}
      />
      {error ? (
        <div role="alert" className="notice error">
          <p>{error}</p>
          <button
            className="secondary"
            onClick={() => {
              left.refresh();
              right.refresh();
            }}
          >
            Retry comparison
          </button>
        </div>
      ) : !left.run || !right.run ? (
        <p role="status" className="section-description">
          Loading both reports…
        </p>
      ) : (
        <>
          <div className="comparison-identities">
            {[left.run, right.run].map((run, index) => (
              <div key={run.run_id}>
                <strong>
                  {index ? 'B' : 'A'} · {revisionName(context, run.candidate_sha) ?? 'Revision'}
                </strong>{' '}
                <Hash value={run.candidate_sha} /> <StatusBadge status={run.status} />{' '}
                {run.stale && <StatusBadge status="stale" />}
                <Identity r={run} />
                <button className="text-button" onClick={() => onOpen(run.run_id)}>
                  Open Passport
                  <ArrowRight size={14} />
                </button>
              </div>
            ))}
          </div>
          {problem ? (
            <p className="notice warning">{problem}</p>
          ) : (
            <>
              <p className="summaryCount">
                {changed} of {comparable.length} check outcomes changed
                {pairs.length !== comparable.length &&
                  ' · ' + (pairs.length - comparable.length) + ' not comparable'}
              </p>
              <div className="table-scroll">
                <table className="comparison-table">
                  <caption className="sr-only">Check outcomes for the two selected runs</caption>
                  <thead>
                    <tr>
                      <th>Check</th>
                      <th>A</th>
                      <th>B</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pairs.map(({ id, first, second }) => {
                      const same = first && second && first.criterion === second.criterion;
                      const open = expanded === id;
                      return (
                        <Fragment key={id}>
                          <tr className={same && first.status !== second.status ? 'change' : ''}>
                            <th scope="row">
                              <button aria-expanded={open} onClick={() => expand(open ? '' : id)}>
                                <ChevronRight aria-hidden="true" />
                                {checkTitle((first ?? second)!)}
                              </button>
                            </th>
                            {[first, second].map((c, i) => (
                              <td key={i}>
                                {c ? (
                                  <>
                                    <StatusBadge status={c.status} />
                                    {!same && <small>{c.criterion}</small>}
                                  </>
                                ) : (
                                  'Unavailable'
                                )}
                              </td>
                            ))}
                          </tr>
                          {open && (
                            <tr className="observed">
                              <th scope="row">Observed</th>
                              {[first, second].map((c, i) => (
                                <td key={i}>{c ? <pre>{c.observed}</pre> : 'Unavailable'}</td>
                              ))}
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

export function HistoryPanel({
  client,
  context,
  onOpen,
  onView,
}: Pick<Props, 'client' | 'context' | 'onOpen' | 'onView'>) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [comparison, setComparison] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [lookup, setLookup] = useState('');
  const generation = useRef(0);

  useEffect(() => {
    const current = ++generation.current;
    setItems([]);
    setCursor(null);
    setError('');
    setLoading(true);
    setSelected([]);
    setComparison([]);
    client
      .history(context.issue_key)
      .then((page) => {
        if (current === generation.current) {
          setItems(page.items);
          setCursor(page.cursor);
        }
      })
      .catch((value) => {
        if (current === generation.current) setError(errorMessage(value));
      })
      .finally(() => {
        if (current === generation.current) setLoading(false);
      });
    return () => {
      generation.current++;
    };
  }, [client, context.issue_key, revision]);

  async function more() {
    if (!cursor || loading) return;
    const current = generation.current;
    setLoading(true);
    setError('');
    try {
      const page = await client.history(context.issue_key, cursor);
      if (current !== generation.current) return;
      setItems((previous) => [
        ...previous,
        ...page.items.filter((item) => !previous.some((old) => old.run_id === item.run_id)),
      ]);
      setCursor(page.cursor);
    } catch (value) {
      if (current === generation.current) setError(errorMessage(value));
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }

  return (
    <div className="timeline">
      <section className="card" aria-label="Run history">
        <PanelHeader eyebrow="The audit trail" title="Run history" icon={<History size={21} />}>
          <button
            className="secondary small-button"
            disabled={loading}
            onClick={() => setRevision((r) => r + 1)}
          >
            <RefreshCw size={14} />
            Refresh history
          </button>
          <form
            className="run-lookup"
            onSubmit={(e) => {
              e.preventDefault();
              onOpen(lookup.trim());
            }}
          >
            <label htmlFor="run-lookup" className="sr-only">
              Have a run ID from an agent?
            </label>
            <div className="inline-form">
              <input
                id="run-lookup"
                required
                pattern="[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}"
                placeholder="Paste the full run ID"
                value={lookup}
                onChange={(e) => setLookup(e.target.value)}
              />
              <button className="secondary" type="submit">
                Open run
              </button>
            </div>
          </form>
        </PanelHeader>
        <p className="section-description">
          Open any run, or select two assessment runs to compare their evidence.
        </p>
        {error && (
          <div role="alert" className="notice error">
            <p>{error}</p>
            <button className="secondary" onClick={() => (cursor ? void more() : setRevision((r) => r + 1))}>
              Retry history
            </button>
          </div>
        )}
        {loading && !items.length ? (
          <p role="status" className="loading-inline">
            <LoaderCircle className="spin" size={18} />
            Loading run history…
          </p>
        ) : !error && !items.length ? (
          <EmptyState title="No verification runs yet">
            <p>Choose a candidate and request your first verification.</p>
            <button onClick={() => onView('contract')}>
              Choose revisions
              <ArrowRight size={15} />
            </button>
          </EmptyState>
        ) : (
          items.length > 0 && (
            <>
              <div className="table-scroll">
                <table className="history-table">
                  <caption className="sr-only">Verification runs for {context.issue_key}</caption>
                  <thead>
                    <tr>
                      <th>
                        <span className="sr-only">Select for comparison</span>
                      </th>
                      <th>Candidate / run</th>
                      <th>State</th>
                      <th>Contract</th>
                      <th>Requested</th>
                      <th>
                        <span className="sr-only">Open run</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...items]
                      .sort((a, b) => b.created_at.localeCompare(a.created_at))
                      .map((item) => (
                        <tr className={selected.includes(item.run_id) ? 'selected' : ''} key={item.run_id}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Compare run ${item.run_id}`}
                              checked={selected.includes(item.run_id)}
                              disabled={
                                item.type !== 'assessment' ||
                                (selected.length === 2 && !selected.includes(item.run_id))
                              }
                              onChange={(e) => {
                                setSelected((previous) =>
                                  e.target.checked
                                    ? [...previous, item.run_id]
                                    : previous.filter((id) => id !== item.run_id),
                                );
                                setComparison([]);
                              }}
                            />
                            {selected.includes(item.run_id) && (
                              <small>{selected[0] === item.run_id ? 'A' : 'B'}</small>
                            )}
                          </td>
                          <td>
                            {revisionName(context, item.candidate_sha)} <Hash value={item.candidate_sha} />
                            <small className="table-subtitle">
                              {item.type === 'stress' ? 'Evolution' : 'Run'} <Hash value={item.run_id} />
                            </small>
                          </td>
                          <td>
                            <StatusBadge status={item.status} />
                            {item.stale && <StatusBadge status="stale" />}
                          </td>
                          <td>
                            <Hash value={item.contract_version} />
                          </td>
                          <td>
                            <time dateTime={item.created_at}>{stamp(item.created_at)}</time>
                          </td>
                          <td>
                            <button
                              className="text-button"
                              onClick={() => onOpen(item.run_id, item.type)}
                              aria-label={`Open run ${item.run_id}`}
                            >
                              Open
                              <ArrowRight size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <div className="history-actions">
                <span className="hint">{selected.length} of 2 runs selected</span>
                <button
                  className="primary"
                  disabled={selected.length !== 2}
                  onClick={() => setComparison([...selected])}
                >
                  <GitCompareArrows size={15} />
                  Compare selected
                </button>
                {cursor && (
                  <button className="secondary small-button" disabled={loading} onClick={() => void more()}>
                    {loading ? 'Loading…' : 'Load more'}
                  </button>
                )}
              </div>
            </>
          )
        )}
      </section>
      {comparison.length === 2 && (
        <RunComparison
          leftId={comparison[0]}
          rightId={comparison[1]}
          client={client}
          context={context}
          onOpen={onOpen}
        />
      )}
    </div>
  );
}
