const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

/** Said aloud, "*" and "#" are not characters a screen reader handles well. */
const SPOKEN = { '*': 'star', '#': 'hash' };

/**
 * The twelve-key pad, as the reference draws it: 72px circles, three across.
 *
 * Shared by the two places a pad belongs, which want the same control for
 * different reasons. In the call dialog it types a number. During a call it
 * sends tones — phone menus, conference PINs, "press 1 for accounts" — and
 * there is no other way to get through one of those from a browser.
 */
export default function Keypad({ onPress, disabled = false, label = 'Keypad' }) {
  return (
    <div className="pad" role="group" aria-label={label}>
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          className="pad-key"
          disabled={disabled}
          onClick={() => onPress(key)}
          aria-label={SPOKEN[key] || key}
        >
          {key}
        </button>
      ))}
    </div>
  );
}
