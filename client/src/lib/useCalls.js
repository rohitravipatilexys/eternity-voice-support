import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/**
 * Polls the call list.
 *
 * Polling rather than server-sent events, for the same reason the PHP build
 * does: an open SSE stream pins a worker for its whole lifetime. It is also
 * one less thing to keep alive through a tunnel.
 *
 * `pause` stops the table being rebuilt underneath a recording that is
 * currently playing — rebuilding would reset the <audio> element.
 */
export function useCalls({ enabled = true, intervalMs = 2000, pause = false, onUnauthorised }) {
  const [calls, setCalls] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);

  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  const unauthorisedRef = useRef(onUnauthorised);
  unauthorisedRef.current = onUnauthorised;

  const refresh = useCallback(async () => {
    if (pauseRef.current) return;
    try {
      const body = await api.listCalls();
      setCalls(body.calls || []);
      setUpdatedAt(new Date());
    } catch (err) {
      if (err.status === 401 && unauthorisedRef.current) unauthorisedRef.current();
      // anything else is transient; the next tick retries
    }
  }, []);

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
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, intervalMs, refresh]);

  return { calls, updatedAt, refresh };
}
