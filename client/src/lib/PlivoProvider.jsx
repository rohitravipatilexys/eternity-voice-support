import { createContext, useCallback, useContext, useEffect, useState } from 'react';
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
 * One registration is also all Plivo gives you: it binds an endpoint to the
 * most recent client to log in. A second tab signed in as the same agent takes
 * the line over, and calls ring there instead.
 */
const PlivoContext = createContext(null);

export function PlivoProvider({ creds, children }) {
  /**
   * Bumped whenever the SDK sees something the history table should re-read.
   * A counter rather than a callback registry: pages come and go with
   * navigation, and a counter cannot leave a stale subscriber behind.
   */
  const [callVersion, setCallVersion] = useState(0);
  const onCallChange = useCallback(() => setCallVersion((n) => n + 1), []);

  const plivo = usePlivo(creds, onCallChange);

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
        plivo,
        alerts,
        callVersion,
        incomingFrom,
        countryCode: (creds && creds.countryCode) || '',
        recordCalls: Boolean(creds && creds.recordCalls),
      }}
    >
      {children}
    </PlivoContext.Provider>
  );
}

export function usePlivoContext() {
  const ctx = useContext(PlivoContext);
  if (!ctx) throw new Error('usePlivoContext must be used inside <PlivoProvider>');
  return ctx;
}
