import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { SessionCredentials } from '../../../shared/contracts.ts';
import { usePhoneLine } from './usePhoneLine.ts';
import { usePlivo } from './usePlivo.ts';
import { useCallAlert } from './useCallAlert.ts';
import { api } from './api.ts';
import { fmtNumber } from './phone-format.ts';

type PlivoHook = ReturnType<typeof usePlivo>;
type CallAlerts = ReturnType<typeof useCallAlert>;

interface PlivoContextValue {
  plivo: PlivoHook;
  alerts: CallAlerts;
  callVersion: number;
  incomingFrom: string | null;
  countryCode: string;
  recordCalls: boolean;
}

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
const PlivoContext = createContext<PlivoContextValue | null>(null);

export function PlivoProvider({
  creds,
  onUnauthorised,
  children,
}: {
  creds: SessionCredentials;
  onUnauthorised: () => void;
  children: ReactNode;
}) {
  /**
   * Bumped whenever the SDK sees something the history table should re-read.
   * A counter rather than a callback registry: pages come and go with
   * navigation, and a counter cannot leave a stale subscriber behind.
   */
  const [callVersion, setCallVersion] = useState(0);
  const onCallChange = useCallback(() => setCallVersion((n) => n + 1), []);

  const busy = useRef(false);
  const { line, requestTakeover, release, releaseOnExit } = usePhoneLine(busy, onUnauthorised);
  const plivo = usePlivo(line === 'active' ? creds : null, onCallChange);
  busy.current = Boolean(plivo.incoming || plivo.active || plivo.dialing);

  useEffect(() => {
    if (line !== 'disconnect') return;
    // usePlivo's cleanup runs when its credentials are removed, before release.
    release().catch(() => {
      // If the server is unreachable, the lease expires automatically.
    });
  }, [line, release]);

  useEffect(() => {
    window.addEventListener('pagehide', releaseOnExit);
    return () => {
      window.removeEventListener('pagehide', releaseOnExit);
      releaseOnExit();
    };
  }, [releaseOnExit]);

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
  const [recordedCaller, setRecordedCaller] = useState<string | null>(null);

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
              onClick={requestTakeover}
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
