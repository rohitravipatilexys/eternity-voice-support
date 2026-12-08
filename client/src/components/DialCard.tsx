import NumberField from './NumberField.tsx';
import Keypad from './Keypad.tsx';
import { fmtNumberSpaced } from '../lib/phone-format.ts';
import { useDialEntry } from '../lib/useDialEntry.ts';

/**
 * The dashboard's Dial card, as the reference lays it out: a number display,
 * the pad, and one Call button under it.
 *
 * It sits beside the call list rather than behind a button because dialling
 * is what this screen is for. The floating button keeps its dialog — it is
 * reachable from the history too, and it is where Contacts and Diagnostics
 * live — but an agent on the console should not have to open anything to
 * make a call.
 *
 * Both this card and the floating dialog call useDialEntry — the same
 * resolution rules, separate fields. A number typed here is promoted the way
 * the dialog would promote it; the dialog still clears its own field when opened.
 */
export default function DialCard({
  countryCode = '',
  busy,
  dialing,
  hint,
  onDial,
  onClearHint,
}) {
  const { target, setTarget, country, setCountry, resolved, typedDigits, press } =
    useDialEntry(countryCode);

  function pressKey(key) {
    if (onClearHint) onClearHint();
    press(key);
  }

  function submit(event) {
    event.preventDefault();
    onDial(resolved);
    // The field is left as it is. A call that fails on a typo is the common
    // case, and clearing it would make the agent retype the whole number to
    // fix one digit.
  }

  /* Dialling out during a call tears down the call in progress, so the card
     goes quiet rather than misfiring. */
  const blocked = Boolean(busy);

  return (
    <section className="panel dial-card" aria-label="Dial">
      <div className="panel-head">
        <h2>Dial</h2>
        {blocked ? <span className="sub">On a call</span> : null}
      </div>

      <form className="panel-body dial-stack" onSubmit={submit}>
        <NumberField
          id="dialCardTarget"
          size="lg"
          value={target}
          onChange={setTarget}
          country={country}
          onCountry={setCountry}
          labelBase="Number to call"
        />

        <Keypad onPress={pressKey} disabled={blocked || dialing} label="Dial pad" />

        <button type="submit" className="btn btn-call btn-lg" disabled={blocked || dialing}>
          {dialing ? 'Calling…' : 'Call'}
        </button>

        {/* Only the preview. The caller ID never changed from one call to the
            next, so a line repeating it under every dial was telling the agent
            something they had read the first time and could not act on
            anyway — and it is still in the header beside the line status. */}
        {typedDigits !== '' ? (
          <p className="field-note muted">
            Will dial{' '}
            <strong className="dial-preview">{fmtNumberSpaced(resolved, country.dial)}</strong>.
          </p>
        ) : null}

        {/* The dialog's own hint line, repeated here: this card can start a
            call, so it has to be able to report one that would not start. */}
        {hint && hint.text ? (
          <p className={`dial-hint muted${hint.error ? ' err' : ''}`}>{hint.text}</p>
        ) : null}
      </form>
    </section>
  );
}
