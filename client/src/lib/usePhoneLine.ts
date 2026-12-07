import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { PhoneLineAction, PhoneLineState } from '../../../shared/contracts.ts';
import { api } from './api.ts';

/** Matches server/phone-line.ts LEASE_MS until the first poll says otherwise. */
const DEFAULT_LEASE_MS = 3 * 60 * 1000;
const HEARTBEATS_BEFORE_DROP = 3;

/** Claim and renew this tab's lease. The provider controls SDK registration. */
export function usePhoneLine(busy: MutableRefObject<boolean>, onUnauthorised?: () => void) {
  const [tabId] = useState(() => crypto.randomUUID());
  const [line, setLine] = useState<PhoneLineState | 'claiming' | 'unavailable'>('claiming');
  const [takeover, setTakeover] = useState(0);
  const held = useRef(false);
  const openingUntil = useRef(0);
  const leaseMs = useRef(DEFAULT_LEASE_MS);
  const onUnauthorisedRef = useRef(onUnauthorised);
  onUnauthorisedRef.current = onUnauthorised;

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    let action: PhoneLineAction = takeover ? 'takeover' : 'claim';
    if (takeover) openingUntil.current = 0;

    const show = (state: PhoneLineState | 'unavailable') => {
      if (busy.current && (state === 'standby' || state === 'unavailable' || state === 'disconnect')) {
        return;
      }
      setLine(state);
    };

    async function check() {
      try {
        const body = await api.phoneLine(tabId, action, busy.current);
        if (stopped) return;
        failures = 0;
        if (body.leaseMs) leaseMs.current = body.leaseMs;
        const state = body.state;

        if (state === 'active') {
          held.current = true;
          openingUntil.current = 0;
          action = 'watch';
          setLine('active');
        } else if (state === 'disconnect') {
          if (busy.current) {
            action = 'watch';
          } else {
            show('disconnect');
            return;
          }
        } else if (state === 'waiting') {
          action = 'takeover';
          show('waiting');
        } else if (state === 'standby') {
          if (action === 'takeover') {
            show('standby');
          } else if (held.current && action !== 'claim') {
            // Lease lapsed. Ask again before logging out of Plivo.
            action = 'claim';
            timer = setTimeout(check, 0);
            return;
          } else if (held.current) {
            held.current = false;
            action = 'watch';
            show('standby');
          } else if (!openingUntil.current || Date.now() < openingUntil.current) {
            // A reload's first claim can lose to the previous page's lease.
            // Keep claiming for one lease so the release on pagehide wins.
            if (!openingUntil.current) openingUntil.current = Date.now() + leaseMs.current;
            action = 'claim';
            show('standby');
          } else {
            action = 'watch';
            show('standby');
          }
        } else {
          show(state);
        }
      } catch (err) {
        if (stopped) return;
        if (err.status === 401) {
          if (onUnauthorisedRef.current) onUnauthorisedRef.current();
          return;
        }
        failures += 1;
        if (failures >= HEARTBEATS_BEFORE_DROP) show('unavailable');
      }
      timer = setTimeout(check, 1500);
    }

    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [busy, tabId, takeover]);

  const requestTakeover = useCallback(() => setTakeover((requested) => requested + 1), []);
  const release = useCallback(() => api.phoneLine(tabId, 'release'), [tabId]);

  /* Withdrawing has to do both halves: stop this poll asking for a
     takeover, and tell the server to drop the queued request. The counter
     is reset first so the restarted poll sends `claim`, which cannot
     re-queue the request in the gap between the two calls. */
  const cancelTakeover = useCallback(() => {
    setTakeover(0);
    return api.phoneLine(tabId, 'release').catch(() => {});
  }, [tabId]);
  const releaseOnExit = useCallback(() => api.releasePhoneLine(tabId), [tabId]);
  return { line, requestTakeover, cancelTakeover, release, releaseOnExit };
}
