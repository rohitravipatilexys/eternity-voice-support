import { COUNTRIES, defaultCountry } from '../lib/countries.js';

/** The country on show: the picker's choice, else the server's configured one. */
export function countryFor(iso, fallbackDial = '') {
  return COUNTRIES.find((c) => c.iso2 === iso) || defaultCountry(fallbackDial);
}

/**
 * A phone number input with a country-code picker in front of it.
 *
 * Written for the dial pad and shared with the contact form and the dashboard
 * card, because a number saved in the phone book and a number typed into the
 * dialler have to be entered the same way — two fields with different rules
 * about what a bare ten digits means would store one number and ring another.
 *
 * The picker is a real <select> sitting transparent over a compact label. That
 * buys the platform's own handling of a 215-row list and keyboard type-ahead
 * (typing "sin" jumps to Singapore) for nothing, while the closed state still
 * reads "+91" instead of "India (+91)".
 *
 * It steps aside entirely when the agent writes the country themselves: once
 * the text starts with "+", a picker would be claiming to control a code that
 * is already in the field.
 *
 * `size="lg"` is the reference's number display: 56px tall, 26px type, the
 * whole thing centred. The two sizes are built differently on purpose. At
 * normal size the picker is absolutely positioned and the input carries the
 * border, which keeps the field one control for the browser's own autofill
 * and focus. At large size the border moves to the wrapper and the picker
 * sits inline, because a 26px number centred in its field cannot also leave a
 * 64px hole on the left for a prefix floating over it.
 */
export default function NumberField({
  id,
  value,
  onChange,
  country,
  onCountry,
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
        <span className="dial-cc">
          <select
            className="dial-cc-select"
            value={country.iso2}
            onChange={(event) => onCountry(event.target.value)}
            aria-label="Country calling code"
          >
            {COUNTRIES.map((c) => (
              <option key={c.iso2} value={c.iso2}>
                {c.name} ({c.dial})
              </option>
            ))}
          </select>
          <span className="dial-cc-label" aria-hidden="true">
            {country.dial}
            <svg
              viewBox="0 0 24 24"
              width="11"
              height="11"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
        </span>
      ) : null}

      <input
        type="text"
        id={id}
        ref={inputRef}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck="false"
        aria-label={showCc ? `${labelBase}, without the ${country.dial} country code` : labelBase}
        {...(showCc && !large
          ? /* Room for the picker, sized to the code on show rather than
               guessed — "+1" and "+1868" differ by three characters. The large
               field needs none of this: there the picker is a real sibling and
               takes its own width in the flow. */
            { style: { paddingLeft: `calc(${country.dial.length}ch + 40px)` } }
          : null)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
