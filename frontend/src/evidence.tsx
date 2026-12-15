import { useState } from 'react';
import {
  GitCommitHorizontal,
  FlaskConical,
  ReceiptText,
  ScanLine,
  SquareDashed,
  Table2,
  CircleCheck,
  CircleX,
  FileCode2,
  Braces,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { assertionDiff, proofMatrix, paymentRows } from './observations';
import type { Evidence } from './types';
import { checkTitle } from './assurance';
import { Hash } from './ui';
function Delta({ value, other }: { value: string; other: string }) {
  let i = 0,
    j = 0;
  while (i < value.length && value[i] === other[i]) i++;
  while (j < Math.min(value.length, other.length) - i && value.at(-1 - j) === other.at(-1 - j)) j++;
  return (
    <code>
      {value.slice(0, i)}
      <mark>{value.slice(i, value.length - j)}</mark>
      {value.slice(value.length - j)}
    </code>
  );
}
function Difference({ log }: { log: string }) {
  const diff = assertionDiff(log);
  if (!diff) return <pre>{log}</pre>;
  const { actual, expected } = diff;
  return (
    <div className="delta">
      <div>
        <small>Expected receipt</small>
        <Delta value={expected} other={actual} />
      </div>
      <div>
        <small>Actual receipt</small>
        <Delta value={actual} other={expected} />
      </div>
    </div>
  );
}
function Mutation({ c, checks }: { c: Evidence; checks: Evidence[] }) {
  const [index, pick] = useState(3);
  const probes = proofMatrix(checks, c.revision_sha);
  const label = (i: number) =>
    ['Fixture suite', 'Fixture suite', 'Independent retry probe', 'Independent mutation witness'][i];
  const snapshot = (i: number) => (i % 2 ? 'Mutated copy' : 'Candidate');
  const selected = probes[index];
  const cell = (i: number) => {
    const result = probes[i];
    const state = result?.status || 'absent';
    const Icon = state === 'passed' ? CircleCheck : state === 'failed' ? CircleX : SquareDashed;
    const text = result
      ? state === 'passed'
        ? 'Passed'
        : state === 'failed'
          ? 'Failed'
          : 'Not verified'
      : 'Unavailable';
    return (
      <td>
        <button
          className={'tile ' + state}
          onClick={() => pick(i)}
          aria-pressed={index === i}
          aria-label={snapshot(i) + ' · ' + label(i) + ' · ' + text}
          aria-controls="measurement"
          title={label(i) + ' on ' + snapshot(i).toLowerCase()}
        >
          <span>
            <Icon />
            {text}
          </span>
          {result?.duration_ms != null && <code>{result.duration_ms} ms</code>}
        </button>
      </td>
    );
  };
  return (
    <section className="mutation">
      <div className="matrixTitle spread">
        <h3>
          <Table2 />
          Proof matrix
        </h3>
        <small>Select a result to inspect</small>
      </div>
      <table aria-label="Proof matrix">
        <thead>
          <tr>
            <td />
            <th scope="col">
              <GitCommitHorizontal />
              Candidate
            </th>
            <th scope="col">
              <FlaskConical />
              Mutated copy
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Fixture suite</th>
            {cell(0)}
            {cell(1)}
          </tr>
          <tr>
            <th scope="row">Independent retry probe</th>
            {cell(2)}
            {cell(3)}
          </tr>
        </tbody>
      </table>
      <section id="measurement" className="reading" aria-live="polite">
        <div className="readTitle spread">
          <h3>
            {label(index)} <ChevronRight /> {snapshot(index)}
          </h3>
          {selected && <span className={selected.status}>{selected.observed.split('\n')[0]}</span>}
        </div>
        <div key={index} className="measurement">
          {!selected ? (
            <p>Unavailable. No observation was recorded for this probe.</p>
          ) : selected.observed.includes('\n') ? (
            <Difference log={selected.observed} />
          ) : (
            <p>{selected.observed}</p>
          )}
        </div>
        <div className="probeMeta">
          {index % 2 ? 'Mutated from' : 'Candidate'} <Hash value={c.revision_sha} />
        </div>
        {selected?.command && <pre>{selected.command}</pre>}
        {selected?.output && (
          <pre>
            {selected.output.slice(0, 8192)}
            {selected.output.length > 8192 ? '…' : ''}
          </pre>
        )}
      </section>
    </section>
  );
}
function PaymentReading({ name, expected, actual }: { name: string; expected: unknown; actual: unknown }) {
  const differs = expected != null && actual != null && expected !== actual;
  return (
    <div className="paymentRead">
      {[expected, actual].map((value, i) => (
        <div key={i} className={i && differs ? 'off' : ''}>
          <small>{i ? 'Observed' : 'Expected'}</small>
          {value == null ? (
            'Unavailable'
          ) : name === 'retryCaptures' ? (
            <div className="measureCount">
              <code>{String(value)}</code>
              {Array.from({ length: Math.min(8, Number(value)) }, (_, j) => (
                <ReceiptText aria-hidden="true" className={i && j >= Number(expected) ? 'red' : ''} key={j} />
              ))}
            </div>
          ) : name === 'sameReceipt' ? (
            <strong>
              <ScanLine /> {value ? 'Same receipt' : 'Different receipt'}
            </strong>
          ) : (
            <code>{String(value)}</code>
          )}
        </div>
      ))}
    </div>
  );
}
function Payment({ c }: { c: Evidence }) {
  const t = c.trace!;
  const rows = paymentRows(t);
  const [focus, change] = useState(
    Math.max(
      0,
      rows.findIndex((x) => x.expected !== x.actual),
    ),
  );
  const sel = rows[focus];
  if (!sel) return <p>Payment observations unavailable.</p>;
  const display = (key: string, value: unknown) =>
    value == null ? 'Unavailable' : key === 'sameReceipt' ? (value ? 'Same' : 'Different') : String(value);
  return (
    <div className="payment">
      <p>
        {t.input.switchProvider == null
          ? 'Payment retry'
          : t.input.switchProvider
            ? 'Provider switch on retry'
            : 'Same provider on retry'}
        {t.input.payment && (
          <>
            {' '}
            · Requested amount <code>{t.input.payment.amount}</code>
          </>
        )}
      </p>
      <div className="gridrow legend">
        <span>Assertion</span>
        <span>Expected</span>
        <span>Observed</span>
        <span>Result</span>
      </div>
      {rows.map((x, i) => (
        <button className="gridrow" onClick={() => change(i)} aria-pressed={focus === i} key={i}>
          <span>{x.label}</span>
          <code>{display(x.key, x.expected)}</code>
          <code>{display(x.key, x.actual)}</code>
          <span
            className={
              x.expected == null || x.actual == null ? 'muted' : x.expected === x.actual ? 'green' : 'red'
            }
          >
            {x.expected == null || x.actual == null
              ? 'Unavailable'
              : x.expected === x.actual
                ? 'Match'
                : 'Mismatch'}
          </span>
        </button>
      ))}
      <section className="observation" aria-live="polite">
        <h3>{sel.label}</h3>
        <PaymentReading name={sel.key} expected={sel.expected} actual={sel.actual} />
        {sel.key === 'sameReceipt' && !t.receipts && <small>Receipt IDs unavailable.</small>}
        {sel.key === 'retryCaptures' && !t.ledger.length && (
          <small>Aggregate counts only. No individual ledger events were supplied.</small>
        )}
      </section>
      {(t.ledger.length > 0 || t.receipts) && (
        <details>
          <summary>Ledger and receipts</summary>
          <pre>{JSON.stringify({ ledger: t.ledger, receipts: t.receipts }, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
export function Inspector({
  c,
  checks = [],
  source,
  requirement,
  advisory,
}: {
  c: Evidence;
  checks?: Evidence[];
  source: string;
  requirement?: string;
  advisory?: boolean;
}) {
  const mutation = c.id === 'mutation';
  const [suite, altered, retry, witness] = proofMatrix(checks, c.revision_sha);
  const missed =
    mutation &&
    c.kind === 'test_weakness' &&
    suite?.status === 'passed' &&
    altered?.status === 'passed' &&
    retry?.status === 'passed' &&
    witness?.status === 'failed';
  const [raw, show] = useState(false);
  const label = missed
    ? 'The fixture suite missed a broken retry'
    : c.kind === 'confirmed_defect'
      ? 'Confirmed defect in retry behavior'
      : c.trace
        ? checkTitle(c)
        : mutation && c.status === 'passed'
          ? 'The fixture suite caught the mutation'
          : checkTitle(c);
  return (
    <article className="inspect" aria-live="polite">
      <div className="spread path">
        <span>
          {source} <ChevronRight /> <code>{c.criterion}</code>
        </span>
        {c.file && (
          <span>
            <FileCode2 />
            <code>
              {c.file}
              {c.line ? ':' + c.line : ''}
            </code>
          </span>
        )}
      </div>
      <div className="copy">
        <div className="row">
          <h2>{label}</h2>
          {advisory && <span className="tag">Advisory</span>}
          {c.kind === 'test_weakness' && <span className="tag">Test weakness</span>}
        </div>
        <p>
          {missed
            ? 'The candidate passed the retry probe. On the mutated copy, only the independent witness caught the change.'
            : mutation
              ? c.observed
              : c.trace && !c.observed.trim().startsWith('{')
                ? c.observed
                : requirement}
        </p>
      </div>
      {mutation ? (
        <Mutation c={c} checks={checks} />
      ) : c.trace ? (
        <Payment c={c} />
      ) : (
        <section className="finding">
          <h3>Observed</h3>
          {c.observed.includes('\n') ? <Difference log={c.observed} /> : <p>{c.observed}</p>}
          {c.duration_ms != null && <code>{c.duration_ms} ms</code>}
        </section>
      )}
      {!mutation && (
        <div className="probeMeta">
          Evaluated revision <Hash value={c.revision_sha} />
        </div>
      )}
      {c.trace && c.duration_ms != null && <code>{c.duration_ms} ms</code>}
      {c.command && <pre>{c.command}</pre>}
      {c.output && (
        <pre>
          {c.output.slice(0, 8192)}
          {c.output.length > 8192 ? '…' : ''}
        </pre>
      )}
      <details onToggle={(e) => show(e.currentTarget.open)}>
        <summary>
          <Braces /> Raw evidence <ChevronDown />
        </summary>
        {raw && <pre>{JSON.stringify(c, null, 2)}</pre>}
      </details>
    </article>
  );
}
