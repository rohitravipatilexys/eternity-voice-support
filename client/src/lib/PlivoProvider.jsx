import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePlivo } from './usePlivo.js';
import { useCallAlert } from './useCallAlert.js';
import { api } from './api.js';
import { fmtNumber } from './format.js';

/**
 * One Plivo registration for the whole signed-in app.
 *
 * This used to live inside <Console>. React unmounts a route's element when
 * you navigate away from it, which ran usePlivo's cleanup — and that cleanup
 * calls client.logout(). So opening the call history silently unregistered the
 * browser: Plivo had nowhere to ring, the caller heard ringback until the
 * 30-second dial timeout, and the agent saw nothing at all. The call record
 * showed a ringing inbound that was never answered, which looks identical to
 * a tab that was simply not watched.
 *
 * Hoisting it above <Routes> means the registration outlives navigation, and
 * the incoming banner can be rendered on any page.
 *
 * Only the tab holding the server lease registers with the shared endpoint.
 */
const PlivoContext = createContext(null);

/** Matches server/phone-line.js LEASE_MS until the first poll says otherwise. */
const DEFAULT_LEASE_MS = 3 * 60 * 1000;
const HEARTBEATS_BEFORE_DROP = 3;

export function PlivoProvider({ creds, onUnauthorised, children }) {
  /**
   * Bumped whenever the SDK sees something the history table should re-read.
   * A counter rather than a callback registry: pages come and go with
   * navigation, and a counter cannot leave a stale subscriber behind.
   */
  const [callVersion, setCallVersion] = useState(0);
  const onCallChange = useCallback(() => setCallVersion((n) => n + 1), []);

  const [tabId] = useState(() => crypto.randomUUID());
  const [line, setLine] = useState('claiming');
  const [takeover, setTakeover] = useState(0);
  const plivo = usePlivo(line === 'active' ? creds : null, onCallChange);
  const busy = useRef(false);
  busy.current = Boolean(plivo.incoming || plivo.active || plivo.dialing);
  const held = useRef(false);
  const openingUntil = useRef(0);
  const leaseMs = useRef(DEFAULT_LEASE_MS);
  const onUnauthorisedRef = useRef(onUnauthorised);
  onUnauthorisedRef.current = onUnauthorised;

  useEffect(() => {
    let stopped = false;
    let timer;
    let failures = 0;
    let action = takeover ? 'takeover' : 'claim';
    if (takeover) openingUntil.current = 0;

    const show = (state) => {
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
  }, [tabId, takeover]);

  useEffect(() => {
    if (line !== 'disconnect') return;
    // usePlivo's cleanup runs when its credentials are removed, before release.
    api.phoneLine(tabId, 'release').catch(() => {
      // If the server is unreachable, the lease expires automatically.
    });
  }, [line, tabId]);

  useEffect(() => {
    const release = () => api.releasePhoneLine(tabId);
    window.addEventListener('pagehide', release);
    return () => {
      window.removeEventListener('pagehide', release);
      release();
    };
  }, [tabId]);

  // Flashes the tab title while a call rings, and raises a desktop
  // notification when the console is not the tab in front. Lifted here with
  // the client, so it fires on the history page too.
  const alerts = useCallAlert(plivo.incoming);

  /**
   * Who is actually calling.
   *
   * The SDK's callerName is the first choice, but it is not reliably the
   * customer's number — it can arrive as the SIP identity of the endpoint being
   * rung, which formats as "Browser endpoint" and tells the agent nothing. The
   * server already wrote the real number when it answered the /plivo/answer
   * webhook, so that record is the fallback.
   */
  const [recordedCaller, setRecordedCaller] = useState(null);

  const sdkCaller = plivo.incoming ? plivo.incoming.from : null;
  // A usable caller formats to a number; anything else is a label.
  const sdkCallerUsable = Boolean(sdkCaller) && fmtNumber(sdkCaller).startsWith('+');

  useEffect(() => {
    if (!plivo.incoming || sdkCallerUsable) {
      setRecordedCaller(null);
      return undefined;
    }

    let cancelled = false;
    api
      .listCalls()
      .then((body) => {
        if (cancelled) return;
        const ringing = (body.calls || []).find(
          (c) => c.direction === 'inbound' && c.status === 'ringing' && c.from,
        );
        if (ringing) setRecordedCaller(ringing.from);
      })
      .catch(() => {
        /* the banner still shows what the SDK gave; nothing worse than before */
      });

    return () => {
      cancelled = true;
    };
  }, [plivo.incoming, sdkCallerUsable]);

  const incomingFrom = sdkCallerUsable ? sdkCaller : recordedCaller || sdkCaller;

  return (
    <PlivoContext.Provider
      value={{
        plivo: line === 'active' ? plivo : {
          ...plivo,
          registration: { cls: '', text: 'Phone inactive in this tab' },
        },
        alerts,
        callVersion,
        incomingFrom,
        countryCode: (creds && creds.countryCode) || '',
        recordCalls: Boolean(creds && creds.recordCalls),
      }}
    >
      {line !== 'active' && (
        <div className="line-status" role="status">
          <span>
            {line === 'claiming' && 'Checking the support line…'}
            {line === 'waiting' && 'Waiting for the other tab to finish and release the line…'}
            {line === 'unavailable' && 'Could not reach the support line. Retrying…'}
            {line === 'disconnect' && 'You released the support line for another tab.'}
            {line === 'standby' && 'The support line is on standby in this tab.'}
          </span>
          {['standby', 'disconnect', 'unavailable'].includes(line) && (
            <button
              type="button"
              className="btn btn-default"
              onClick={() => setTakeover((requested) => requested + 1)}
            >
              Take over
            </button>
          )}
        </div>
      )}
      {children}
    </PlivoContext.Provider>
  );
}

export function usePlivoContext() {
  const ctx = useContext(PlivoContext);
  if (!ctx) throw new Error('usePlivoContext must be used inside <PlivoProvider>');
  return ctx;
}
