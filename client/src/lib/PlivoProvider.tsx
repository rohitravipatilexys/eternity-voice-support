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
import LineWaitingDialog from '../components/LineWaitingDialog.tsx';
import LineHandedOverDialog from '../components/LineHandedOverDialog.tsx';
import LineOfflineDialog from '../components/LineOfflineDialog.tsx';
import LineStandbyDialog from '../components/LineStandbyDialog.tsx';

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
/* The strip appears after about four seconds, which is eager on purpose. A
   dialog on that timer would fire on every server restart and every dropped
   wifi frame. A fault still unresolved this long after is not a blip: no
   call can ring, and every ring in that window is a customer hearing
   nothing. */
const OUTAGE_DIALOG_AFTER_MS = 20000;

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
  const { line, requestTakeover, cancelTakeover, declineLine, release, releaseOnExit } = usePhoneLine(
    busy,
    onUnauthorised,
  );
  const plivo = usePlivo(line === 'active' ? creds : null, onCallChange);
  busy.current = Boolean(plivo.incoming || plivo.active || plivo.dialing);

  useEffect(() => {
    if (line !== 'disconnect') return;
    // usePlivo's cleanup runs when its credentials are removed, before release.
    release().catch(() => {
      // If the server is unreachable, the lease expires automatically.
    });
  }, [line, release]);

  /* The handover is announced once and then handed to the strip, so the
     page is not blocked for longer than it takes to read. Arming it again
     whenever this tab holds the line means a second handover interrupts as
     loudly as the first, instead of being silently folded into the strip. */
  const [handoverSeen, setHandoverSeen] = useState(false);
  useEffect(() => {
    if (line === 'active') setHandoverSeen(false);
  }, [line]);

  const [outageAck, setOutageAck] = useState(false);
  const [outageOverdue, setOutageOverdue] = useState(false);
  useEffect(() => {
    if (line !== 'unavailable') {
      setOutageOverdue(false);
      setOutageAck(false);
      return undefined;
    }
    const timer = setTimeout(() => setOutageOverdue(true), OUTAGE_DIALOG_AFTER_MS);
    return () => clearTimeout(timer);
  }, [line]);

  /* The standby explanation is for the first encounter only, and only for a
     tab that has never held the line. A tab that had the line and lost it is
     told by the handover dialog, which says something this one does not —
     that it was taking calls a moment ago. A tab that let the line go asked
     for that. Neither needs to be told what standby is. */
  const [standbySeen, setStandbySeen] = useState(false);
  const everActive = useRef(false);
  useEffect(() => {
    if (line === 'active') everActive.current = true;
  }, [line]);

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

  const showHandover = line === 'disconnect' && !handoverSeen;
  const showOutage = line === 'unavailable' && outageOverdue && !outageAck;
  const showStandby = line === 'standby' && !standbySeen && !everActive.current;

  return (
    <PlivoContext.Provider
      value={{
        plivo: line === 'active' ? plivo : {
          ...plivo,
          /* An empty cls fell through to "Connecting", so a tab that had
             deliberately released the line sat on an amber "Registering this
             browser with Plivo…" for as long as it was open — the opposite of
             the truth, and the one place an agent looks to see whether calls
             will reach them. */
          registration: {
            cls: line === 'claiming' ? 'connecting' : line === 'unavailable' ? 'bad' : 'standby',
            text: 'Phone inactive in this tab',
          },
        },
        alerts,
        callVersion,
        incomingFrom,
        countryCode: (creds && creds.countryCode) || '',
        recordCalls: Boolean(creds && creds.recordCalls),
      }}
    >
      {/* The strip carries the states that simply happened to this tab. The
          one state the agent asked for - waiting on a takeover - gets a
          dialog instead, because it is the answer to a button they pressed
          and the only place the request can be taken back. */}
      {line !== 'active' && line !== 'waiting' && !showHandover && !showOutage && !showStandby && (
        <div className="line-status alert" role="status">
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            className="alert-icon"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v6M12 17h.01" />
          </svg>
          <span className="line-status-text">
            {line === 'claiming' && 'Checking the support line…'}
            {line === 'unavailable' && 'Could not reach the support line. Retrying…'}
            {line === 'disconnect' && 'You released the support line for another tab. Calls will not ring here.'}
            {line === 'standby' && 'The support line is on standby in this tab. Calls will not ring here.'}
          </span>
          {/* Not offered while the server is unreachable. A takeover is a
              request to that same server, so the button could not do
              anything but fail silently — and offering the fix for "another
              tab has the line" next to "we cannot reach the line" is how an
              agent ends up believing they tried something. */}
          {['standby', 'disconnect'].includes(line) && (
            <button
              type="button"
              className="btn btn-default line-status-btn"
              onClick={requestTakeover}
            >
              Take over
            </button>
          )}
        </div>
      )}
      {line === 'waiting' && <LineWaitingDialog onCancel={cancelTakeover} />}
      {showHandover && (
        <LineHandedOverDialog
          onTakeOver={() => {
            setHandoverSeen(true);
            requestTakeover();
          }}
          onDismiss={() => setHandoverSeen(true)}
        />
      )}
      {showOutage && <LineOfflineDialog onDismiss={() => setOutageAck(true)} />}
      {showStandby && (
        <LineStandbyDialog
          onTakeOver={() => {
            setStandbySeen(true);
            requestTakeover();
          }}
          onDismiss={() => {
            setStandbySeen(true);
            declineLine();
          }}
        />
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
