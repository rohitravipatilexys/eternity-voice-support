import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallRecord } from '../../../shared/contracts.ts';
import { api } from './api.ts';
import { createRefreshQueue } from './call-refresh.ts';

/**
 * Polls the call list.
 *
 * Polling rather than server-sent events, for the same reason the PHP build
 * does: an open SSE stream pins a worker for its whole lifetime. It is also
 * one less thing to keep alive through a tunnel.
 *
 * `pause` stops the table being rebuilt underneath a recording that is
 * currently playing — rebuilding would reset the <audio> element.
 *
 * After the first full list, later polls ask only for rows changed since
 * that response, and those rows are merged in. The export endpoints still
 * read the whole file.
 */
export function useCalls({ enabled = true, intervalMs = 2000, pause = false, onUnauthorised }) {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [updatedAt, setUpdatedAt] = useState(null);

  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  const unauthorisedRef = useRef(onUnauthorised);
  unauthorisedRef.current = onUnauthorised;

  const sinceRef = useRef('');
  const queueRef = useRef(null);
  if (queueRef.current === null) queueRef.current = createRefreshQueue();
  const queue = queueRef.current;

  const refresh = useCallback(() => queue.request(async (epoch) => {
    if (pauseRef.current) return;
    const since = sinceRef.current;
    try {
      const body = await api.listCalls(since);
      if (epoch !== queue.epoch()) return;
      const incoming = body.calls || [];
      setCalls((current) => {
        if (!since) return incoming;
        const merged = new Map(current.map((call) => [call.uuid, call]));
        for (const call of incoming) merged.set(call.uuid, call);
        return [...merged.values()].sort((a, b) =>
          String(b.startedAt || '').localeCompare(String(a.startedAt || '')),
        );
      });
      const stamp = incoming.reduce((max, call) => {
        const value = String(call.updatedAt || call.startedAt || '');
        return value > max ? value : max;
      }, since);
      if (stamp) sinceRef.current = stamp;
      setUpdatedAt(new Date());
    } catch (err) {
      if (epoch !== queue.epoch()) return;
      if (err.status === 401 && unauthorisedRef.current) unauthorisedRef.current();
      // anything else is transient; the next tick retries
    }
  }), [queue]);

  useEffect(() => {
    if (!enabled) return undefined;

    let handle = null;
    const start = () => {
      if (handle) return;
      refresh();
      handle = setInterval(refresh, intervalMs);
    };
    const stop = () => {
      if (!handle) return;
      clearInterval(handle);
      handle = null;
    };

    // Don't keep hitting the server while the tab is hidden.
    const onVisibility = () => (document.hidden ? stop() : start());

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      queue.bump();
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, intervalMs, refresh, queue]);

  return { calls, updatedAt, refresh };
}
