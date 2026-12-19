import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

export function useResource(url) {
  const { authFetch } = useAuth();
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const { signal } = controller;
    authFetch(url, { signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const data = await r.json();
        if (!signal.aborted) setResult({ url, attempt, data });
      })
      .catch((e) => {
        if (!signal.aborted)
          setResult({
            url,
            attempt,
            error:
              e.message === '404' ? 'Eintrag nicht gefunden.' : 'Die Daten konnten nicht geladen werden.',
          });
      });
    return () => controller.abort();
  }, [url, attempt, authFetch]);
  const current = result?.url === url && result.attempt === attempt;
  return {
    data: current ? result.data : undefined,
    error: current ? result.error : null,
    loading: !current,
    retry: () => setAttempt((a) => a + 1),
  };
}

export const formatDay = (value) =>
  new Date(value).toLocaleDateString('de-AT', {
    timeZone: 'Europe/Vienna',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
