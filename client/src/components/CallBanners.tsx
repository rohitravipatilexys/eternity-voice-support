import { useEffect, useState } from 'react';
import Keypad from './Keypad.tsx';
import { fmtNumberSpaced } from '../lib/phone-format.ts';
import { fmtDuration } from '../lib/time-format.ts';
import { usePlivoContext } from '../lib/PlivoProvider.tsx';
import { useContactsContext } from '../lib/ContactsProvider.tsx';

/**
 * "Someone is calling", as the centred dialog the reference mock-ups use.
 *
 * It was a band across the top of the page, which is the right shape for a
 * state you work alongside — and the wrong one for a question with a deadline.
 * A ringing call is answered or lost inside thirty seconds, so it now takes
 * the screen and puts the two decisions under the caller's name.
 *
 * The call in progress stayed a band deliberately. Nothing has to be decided
 * during it, and a dialog over the history would have taken away the ability
 * to look a caller up mid-conversation.
 */
export function IncomingBanner({ from, countryCode, onAnswer, onReject }) {
  /* The caller arrives from the SDK as a SIP URI whose user part is their
     number. fmtNumberSpaced digs it out, so this says who is calling rather
     than "Browser endpoint". */
  const shown = from ? fmtNumberSpaced(from, countryCode) : 'Unknown caller';

  /* A name, when the phone book has one. It leads, because deciding whether
     to pick up is the only decision this dialog exists for, and "Ravi Kumar"
     answers that faster than ten digits do. The number stays underneath — the
     agent still needs to know which line they are about to be on. */
  const { lookup } = useContactsContext();
  const contact = from ? lookup(from) : null;

  /* The reference puts the name and the firm in one heading, separated by a
     comma — "Vikram Shah, Sample Securities B" — with the number on the line
     under it. A caller the book does not know has no name to lead with, so
     the number takes the heading and the line below says why there is no
     name rather than leaving a blank. */
  const heading = contact
    ? [contact.name, contact.company].filter(Boolean).join(', ')
    : shown;

  return (
    <div className="modal-backdrop">
      <div className="modal call-modal" role="dialog" aria-modal="true" aria-label="Incoming call">
        {/* A ringer, not a handset: the reference uses a bell here, and it
            is the better glyph — a handset is what the Answer button means,
            and the two would have said the same thing twice. */}
        <span className="call-ring" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" />
          </svg>
        </span>

        <p className="call-kicker">Incoming call · ringing</p>

        <h2 className="call-who">{heading}</h2>

        <p className="call-number">{contact ? shown : 'Not in the phone book'}</p>

        <div className="call-actions">
          <button className="btn btn-answer btn-lg" onClick={onAnswer} autoFocus>
            Answer
          </button>
          <button className="btn btn-reject btn-lg" onClick={onReject}>
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The call in progress, as the dialog the reference mock-up uses — the same
 * 520px card as the incoming one, with the timer where the ring was.
 *
 * It was a band across the top of the page. A band is the right shape for a
 * state you work alongside, and that was the argument for keeping it; the
 * reference makes the opposite call, and on a one-line support desk it is the
 * better one. There is nothing else to be doing: the console polls, the
 * history is a review screen, and an agent reaching for the table mid-call is
 * usually looking for the person they are already talking to.
 *
 * Outbound and inbound share it. Once a call is up the two are the same
 * situation and the same three facts — who, how long, and the way out.
 *
 * The timer counts from startedAt rather than from a stored tick, so it stays
 * right even if the tab is backgrounded and the interval is throttled.
 */
export function ActiveCall({
  from,
  countryCode,
  startedAt,
  muted,
  recording,
  onToggleMute,
  onDtmf,
  onHangup,
}) {
  const [elapsed, setElapsed] = useState(0);

  /* The pad is shut until it is wanted. Open by default it would be most of
     the dialog, and most calls never need a tone. */
  const [padOpen, setPadOpen] = useState(false);

  /* What has been sent, echoed back. A tone leaves no trace otherwise — the
     agent presses 4 and has only the far end's reaction to go on, which on a
     bad line is nothing at all. Capped so a long PIN cannot widen the card. */
  const [sent, setSent] = useState('');
  const { lookup } = useContactsContext();
  const contact = from ? lookup(from) : null;
  const shown = from ? fmtNumberSpaced(from, countryCode) : 'Unknown';

  /* Name and firm in one heading, as on the incoming dialog. The reference
     shows no number here at all — by this point the agent is talking to them,
     and the number was on screen a moment ago. It stands in as the heading
     only when the phone book has no name to use. */
  const heading = contact
    ? [contact.name, contact.company].filter(Boolean).join(', ')
    : shown;

  useEffect(() => {
    const tick = () => setElapsed((Date.now() - startedAt) / 1000);
    tick();
    const handle = setInterval(tick, 500);
    return () => clearInterval(handle);
  }, [startedAt]);

  function press(digit) {
    if (onDtmf) onDtmf(digit);
    setSent((previous) => (previous + digit).slice(-24));
  }

  return (
    <div className="modal-backdrop">
      <div className="modal call-modal" role="dialog" aria-modal="true" aria-label="Call in progress">
        <p className="call-kicker">{recording ? 'Connected · recording' : 'Connected'}</p>

        <h2 className="call-who">{heading}</h2>

        {/* The one thing an agent actually watches, so it is the largest thing
            on the dialog. aria-live would read every tick aloud, so the timer
            is left to the eye and the state is in the line above it. */}
        <p className="call-timer">{fmtDuration(elapsed)}</p>

        {padOpen ? (
          <>
            {/* aria-live, because the digits are the one thing here a screen
                reader cannot get from the button that was just pressed — it
                confirms the tone went out. */}
            <p className="call-sent" aria-live="polite">
              {sent === '' ? 'Tones you send appear here' : sent}
            </p>
            <Keypad onPress={press} label="Send a tone" />
          </>
        ) : null}

        <div className="call-actions">
          <button
            type="button"
            className={`btn btn-default btn-lg${muted ? ' on' : ''}`}
            onClick={onToggleMute}
            aria-pressed={muted}
          >
            {muted ? 'Unmute' : 'Mute'}
          </button>
          <button
            type="button"
            className={`btn btn-default btn-lg${padOpen ? ' on' : ''}`}
            onClick={() => setPadOpen((open) => !open)}
            aria-pressed={padOpen}
          >
            Keypad
          </button>
          <button type="button" className="btn btn-danger btn-lg" onClick={onHangup}>
            Hang up
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Both call dialogs, wired to the app-wide registration.
 *
 * <AppShell> renders this on every signed-in screen, so wherever the agent
 * happens to be standing when a call arrives, the Answer button is on screen.
 */
export function LiveCallBanners() {
  const { plivo, countryCode, incomingFrom, recordCalls } = usePlivoContext();

  return (
    <>
      {plivo.incoming ? (
        <IncomingBanner
          from={incomingFrom || plivo.incoming.from}
          countryCode={countryCode}
          onAnswer={plivo.answer}
          onReject={plivo.reject}
        />
      ) : null}

      {plivo.active ? (
        <ActiveCall
          from={plivo.active.from}
          countryCode={countryCode}
          startedAt={plivo.active.startedAt}
          muted={plivo.muted}
          recording={recordCalls}
          onToggleMute={plivo.toggleMute}
          onDtmf={plivo.sendDtmf}
          onHangup={plivo.hangup}
        />
      ) : null}
    </>
  );
}
