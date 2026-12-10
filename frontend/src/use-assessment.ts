import { useEffect, useState } from 'react';
import { assertRunScope, errorMessage, isPending } from './assurance';
import type { Assessment, Client } from './types';

export function useAssessment(client: Client, issue: string, runId: string | null) {
  const [data, setData] = useState<Assessment | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    setError('');
    setData(previous => previous?.run_id === runId ? previous : null);
    if (!runId) { setLoading(false); return; }
    async function read() {
      setLoading(true);
      try {
        const next = assertRunScope(await client.assessment(issue, runId!), issue, runId!);
        if (cancelled) return;
        setData(next);
        setError('');
        if (isPending(next.status)) timer = setTimeout(read, document.hidden ? 10000 : 1500);
      } catch (value) {
        if (!cancelled) { setError(errorMessage(value)); setData(null); }
      } finally { if (!cancelled) setLoading(false); }
    }
    void read();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [client, issue, runId, revision]);
  return { run: data?.run_id === runId ? data : null, error, loading,
    refresh: () => setRevision(previous => previous + 1) };
}
