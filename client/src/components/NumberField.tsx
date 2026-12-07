export { countryFor } from '../lib/countries.ts';

/**
 * A phone number input with the calling code shown in front of it.
 *
 * Written for the dial pad and shared with the contact form and the dashboard
 * card, because a number saved in the phone book and a number typed into the
 * dialler have to be entered the same way — two fields with different rules
 * about what a bare ten digits means would store one number and ring another.
 *
 * The code is a label, not a picker. This console dials one country, the one
 * the server is configured for, and a list of others was sitting on top of
 * the number: on the large dial card the invisible select covered the whole
 * field, so a click opened the country list and the keyboard never reached
 * the digits.
 *
 * It steps aside when the agent writes the country themselves: once the text
 * starts with "+", a prefix would be claiming to control a code that is
 * already in the field.
 *
 * `size="lg"` is the reference's number display: 56px tall, 26px type, the
 * whole thing centred. The two sizes are built differently on purpose. At
 * normal size the prefix is absolutely positioned and the input carries the
 * border, which keeps the field one control for the browser's own autofill
 * and focus. At large size the border moves to the wrapper and the prefix
 * sits inline, because a 26px number centred in its field cannot also leave a
 * hole on the left for a prefix floating over it.
 */
export default function NumberField({
  id,
  value,
  onChange,
  country,
  inputRef = null,
  placeholder = '98765 43210',
  labelBase = 'Number',
  size = 'md',
}) {
  const typed = String(value ?? '').trim();
  const showCc = !typed.startsWith('+');
  const large = size === 'lg';

  return (
    <div className={`dial-field${large ? ' dial-field-lg' : ''}`}>
      {showCc ? (
        <span className="dial-cc" aria-hidden="true">
          <span className="dial-cc-label">{country.dial}</span>
        </span>
      ) : null}

      <input
        type="text"
        id={id}
        ref={inputRef}
        inputMode="tel"
        placeholder={placeholder}
        autoComplete="off"
        spellCheck="false"
        aria-label={showCc ? `${labelBase}, without the ${country.dial} country code` : labelBase}
        {...(showCc && !large
          ? /* Room for the prefix, sized to the code on show rather than
               guessed — "+1" and "+1868" differ by three characters. The large
               field needs none of this: there the prefix is a real sibling and
               takes its own width in the flow. */
            { style: { paddingLeft: `calc(${country.dial.length}ch + 28px)` } }
          : null)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
