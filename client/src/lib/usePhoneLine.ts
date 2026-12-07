import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { PhoneLineState } from '../../../shared/contracts.ts';
import { api } from './api.ts';
import { createPhoneLinePoll } from './phone-line-poll.ts';
import type { PhoneLinePoll } from './phone-line-poll.ts';

/** Claim and renew this tab's lease. The provider controls SDK registration. */
export function usePhoneLine(busy: MutableRefObject<boolean>, onUnauthorised?: () => void) {
  const [tabId] = useState(() => crypto.randomUUID());
  const [line, setLine] = useState<PhoneLineState | 'claiming' | 'unavailable'>('claiming');
  const onUnauthorisedRef = useRef(onUnauthorised);
  const pollRef = useRef<PhoneLinePoll | null>(null);
  onUnauthorisedRef.current = onUnauthorised;

  useEffect(() => {
    const poll = createPhoneLinePoll({
      post: (action) => api.phoneLine(tabId, action, busy.current),
      onState: setLine,
      onUnauthorised: () => {
        if (onUnauthorisedRef.current) onUnauthorisedRef.current();
      },
      isBusy: () => busy.current,
    });
    pollRef.current = poll;
    poll.start();
    return () => {
      poll.stop();
      if (pollRef.current === poll) pollRef.current = null;
    };
  }, [busy, tabId]);

  const requestTakeover = useCallback(() => {
    pollRef.current?.seekTakeover();
  }, []);

  /* Cancel and "stay on standby" are the same sequence: the poll must not
     resume until the request already in flight has settled and any line it
     picked up has been released. */
  const declineLine = useCallback(
    () => pollRef.current?.yieldToWatch() ?? Promise.resolve(),
    [],
  );

  const release = useCallback(() => api.phoneLine(tabId, 'release'), [tabId]);
  const releaseOnExit = useCallback(() => api.releasePhoneLine(tabId), [tabId]);
  return {
    line,
    requestTakeover,
    cancelTakeover: declineLine,
    declineLine,
    release,
    releaseOnExit,
  };
}
