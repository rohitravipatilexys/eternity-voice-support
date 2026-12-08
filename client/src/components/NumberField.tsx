import CountryPicker from './CountryPicker.tsx';

export { countryFor } from '../lib/countries.ts';

/**
 * A phone number input with its calling code in front of it.
 *
 * Written for the dial pad and shared with the contact form and the dashboard
 * card, because a number saved in the phone book and a number typed into the
 * dialler have to be entered the same way — two fields with different rules
 * about what a bare ten digits means would store one number and ring another.
 *
 * The code is a picker when a caller passes `onCountry`, and a plain label
 * when it does not. Both render the same box in the same place, so a field
 * that cannot change country still lines up with one that can.
 *
 * Either way the code never covers the number. An earlier picker did — a
 * transparent <select> across the whole field — and a click meant for the
 * digits opened a country list instead. The prefix is its own box, sized to
 * its own content; the input owns the rest of the field.
 *
 * It steps aside entirely when the agent writes the country themselves: once
 * the text starts with "+", a prefix would be claiming to control a code that
 * is already in the field.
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
  onCountry = null,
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
        onCountry ? (
          <CountryPicker country={country} onCountry={onCountry} />
        ) : (
          <span className="dial-cc" aria-hidden="true">
            <span className="dial-cc-label">{country.dial}</span>
          </span>
        )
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
               guessed — "+1" and "+1868" differ by three characters. The
               picker needs a little more for its chevron. The large field
               needs none of this: there the prefix is a real sibling and
               takes its own width in the flow. */
            {
              style: {
                paddingLeft: `calc(${country.dial.length}ch + ${onCountry ? 44 : 28}px)`,
              },
            }
          : null)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
