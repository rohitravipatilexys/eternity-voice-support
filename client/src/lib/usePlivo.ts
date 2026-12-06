import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SessionCredentials } from '../../../shared/contracts.ts';
import { api } from './api.ts';
import { startRing, stopRing } from './ringtone.ts';

/**
 * Wraps the Plivo Browser SDK in a hook.
 *
 * The SDK is an event emitter that wants to be set up once and torn down once,
 * so the client lives in a ref and the handlers are registered a single time.
 * They talk to React through setState and refs rather than closing over state,
 * which would otherwise go stale the moment a second call arrives.
 *
 * Two independent feeds make up the console, exactly as in the PHP build:
 *   1. polling /api/calls  -> the history table (what the server saw)
 *   2. this hook           -> ringing and answering the actual audio
 */
export function usePlivo(creds: SessionCredentials | null, onCallChange: () => void) {
  const [registration, setRegistration] = useState({ cls: '', text: 'Connecting…' });
  const [incoming, setIncoming] = useState<{ from: string } | null>(null);
  const [active, setActive] = useState<{ from: string; startedAt: number } | null>(null);
  const [muted, setMuted] = useState(false);
  const [dialing, setDialing] = useState(false);
  const [hint, setHint] = useState({ text: '', error: false });

  const plivoRef = useRef<PlivoBrowser | null>(null);
  const uuidRef = useRef<string | null>(null); // CallUUID of whatever is on screen
  const fromRef = useRef<string | null>(null); // who we are talking to, inbound or out
  const changeRef = useRef(onCallChange);
  changeRef.current = onCallChange;

  const notify = useCallback(() => {
    if (changeRef.current) changeRef.current();
  }, []);

  /** Tell the server what happened in the browser; purely for the history table. */
  const postStatus = useCallback(
    (status) => {
      const uuid = uuidRef.current;
      if (!uuid) return;
      api.setCallStatus(uuid, status).then(notify).catch(() => {
        /* cosmetic — the webhooks are the source of truth */
      });
    },
    [notify],
  );

  /* Dropping the credentials logs the SDK out in the set-up effect below.
     Clear the call flags before paint: PlivoProvider copies busy from this
     state into a ref that usePhoneLine reads on poll. useEffect would leave
     one frame (and an unlucky poll) still busy, which blocks disconnect and
     tells the server to hold a busy lease after this tab is no longer active. */
  useLayoutEffect(() => {
    if (creds) return;
    setIncoming(null);
    setActive(null);
    setDialing(false);
    setMuted(false);
  }, [creds]);

  /* ----------------------------------------------------------- set-up */

  useEffect(() => {
    if (!creds) return undefined;

    /* An admin is given no SIP username or password, so there is nothing to
       register with — and that is the point rather than an oversight. The
       endpoint accepts one registration at a time, so an admin tab that
       registered would be taking the agent's calls. Leaving registration
       null also means the header shows no line status for a role that does
       not hold the line. */
    if (!creds.username || !creds.password) return undefined;

    setRegistration({ cls: '', text: 'Connecting…' });
    if (!window.Plivo) {
      setRegistration({ cls: 'bad', text: 'Plivo SDK did not load' });
      return undefined;
    }

    const plivo = new window.Plivo({
      debug: 'INFO',
      permOnClick: true,
      enableTracking: true,
      closeProtection: true,
    });
    plivoRef.current = plivo;

    const client = plivo.client;

    client.on('onLogin', () => setRegistration({ cls: 'ok', text: 'Ready for calls' }));

    client.on('onLoginFailed', (err) => {
      setRegistration({ cls: 'bad', text: 'Login failed' });
      console.error('Plivo login failed:', err);
    });

    client.on('onIncomingCall', (callerName, extraHeaders, callInfo) => {
      uuidRef.current = (callInfo && callInfo.callUUID) || null;

      /* What Plivo puts in callerName for an inbound leg is not guaranteed to
         be the customer's number — it can be the SIP identity of the endpoint
         being rung, which is useless to the agent. Logged so the shape is
         visible if this ever looks wrong again; the provider falls back to the
         number the server recorded. */
      console.debug('[plivo] incoming', { callerName, extraHeaders, callInfo });

      fromRef.current = callerName;
      setIncoming({ from: callerName });
      startRing();
    });

    client.on('onIncomingCallCanceled', () => {
      stopRing();
      setIncoming(null);
      uuidRef.current = null;
      notify();
    });

    client.on('onCallAnswered', () => {
      stopRing();
      setIncoming(null);
      setActive({ from: fromRef.current, startedAt: Date.now() });
      postStatus('in-progress');
    });

    client.on('onCallTerminated', () => {
      stopRing();
      setIncoming(null);
      setActive(null);
      setMuted(false);
      setDialing(false);
      setHint({ text: 'Call ended.', error: false });
      postStatus('completed');
      uuidRef.current = null;
      notify();
    });

    client.on('onCallFailed', (reason) => {
      console.warn('Call failed:', reason);
      stopRing();
      setIncoming(null);
      setActive(null);
      setMuted(false);
      setDialing(false);
      setHint({ text: String(reason || 'Call failed'), error: true });
      uuidRef.current = null;
      notify();
    });

    // Outgoing calls: onCalling fires as soon as we dial; onCallAnswered and
    // onCallTerminated above cover the rest.
    client.on('onCalling', () => {
      setHint({ text: 'Dialling…', error: false });
      setActive({ from: fromRef.current || 'outbound call', startedAt: Date.now() });
    });

    client.on('onMediaConnected', () => {
      setHint({ text: 'Connected — audio flowing.', error: false });
    });

    client.login(creds.username, creds.password);

    return () => {
      stopRing();
      try {
        client.logout();
      } catch {
        /* never registered */
      }
      plivoRef.current = null;
    };
  }, [creds, notify, postStatus]);

  /* ---------------------------------------------------------- actions */

  const answer = useCallback(() => {
    stopRing();
    const plivo = plivoRef.current;
    if (plivo) plivo.client.answer(uuidRef.current || undefined);
  }, []);

  const reject = useCallback(() => {
    stopRing();
    const plivo = plivoRef.current;
    if (plivo) plivo.client.reject(uuidRef.current || undefined);
    setIncoming(null);
    postStatus('rejected');
    uuidRef.current = null;
  }, [postStatus]);

  const hangup = useCallback(() => {
    const plivo = plivoRef.current;
    if (plivo) plivo.client.hangup();
    setActive(null);
    setMuted(false);
    postStatus('completed');
    uuidRef.current = null;
  }, [postStatus]);

  /**
   * Send one DTMF tone on the call in progress.
   *
   * This is the whole reason the in-call pad exists: a phone menu, a
   * conference PIN, "press 1 for accounts". Without it those calls simply
   * cannot be completed from the browser, because there is nothing else that
   * puts a tone on the line.
   *
   * The SDK's default sends the tone both in-band and out-of-band, which is
   * the combination that survives the most carriers — left alone deliberately.
   * A failure is logged rather than thrown: a tone that does not land must not
   * take the call down with it.
   */
  const sendDtmf = useCallback((digit) => {
    const plivo = plivoRef.current;
    if (!plivo || !plivo.client) return;
    try {
      plivo.client.sendDtmf(String(digit));
    } catch (err) {
      console.error('Plivo sendDtmf failed:', err);
    }
  }, []);

  const toggleMute = useCallback(() => {
    const plivo = plivoRef.current;
    if (!plivo) return;
    setMuted((wasMuted) => {
      const next = !wasMuted;
      if (next) plivo.client.mute();
      else plivo.client.unmute();
      return next;
    });
  }, []);

  /**
   * Place an outbound call.
   *
   * The SDK wants a full SIP address for endpoints; bare digits are left alone
   * so Plivo treats them as a phone number. The self-test keywords go through
   * untouched — the server recognises them and answers itself.
   */
  const dial = useCallback((rawTarget) => {
    const target = String(rawTarget || '').trim();
    if (!target) {
      setHint({ text: 'Enter a number to call.', error: true });
      return;
    }
    if (!plivoRef.current) {
      setHint({ text: 'Not registered with Plivo yet.', error: true });
      return;
    }

    const isKeyword = /^(test|echo)$/i.test(target);
    let destination = target;
    if (!isKeyword && !/^\+?[0-9\s-]+$/.test(target) && !target.includes('@')) {
      destination = `${target}@phone.plivo.com`;
    }

    fromRef.current = target;
    setDialing(true);
    setHint({ text: `Placing call to ${target}…`, error: false });

    try {
      plivoRef.current.client.call(destination);
    } catch (err) {
      setDialing(false);
      setHint({ text: `Could not start the call: ${err.message}`, error: true });
    }
  }, []);

  const clearHint = useCallback(() => setHint({ text: '', error: false }), []);

  return {
    registration,
    incoming,
    active,
    muted,
    dialing,
    hint,
    /** True while anything is ringing in or connected. */
    busy: Boolean(incoming || active),
    answer,
    reject,
    hangup,
    toggleMute,
    sendDtmf,
    dial,
    clearHint,
  };
}
