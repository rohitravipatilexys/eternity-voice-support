/** Numbers the agent types, and numbers the console shows. */

import { formatPartyNumber } from '../../../shared/phone-number.ts';
import { COUNTRIES } from './countries.ts';

/**
 * What the dial pad hands to Plivo.
 *
 * The field is the national number for the country on the picker, so the
 * code is always prepended. This does not guess: 9188887777 is a real Indian
 * mobile, and treating it as already international dials the wrong country.
 * A full international number is typed with "+", and that passes through.
 * Keywords, SIP addresses and endpoint usernames go out as typed.
 */
export function dialTarget(typed, dial) {
  const t = String(typed ?? '').trim();
  if (t === '') return t;
  if (/^(test|echo)$/i.test(t)) return t;
  if (t.includes('@') || t.startsWith('+')) return t;
  if (!/^[0-9\s()-]+$/.test(t)) return t;

  const cc = String(dial || '').replace(/[^0-9]/g, '');
  const national = t.replace(/[^0-9]/g, '').replace(/^0+/, '');
  return `+${cc}${national}`;
}

/** A call participant, as E.164. Missing values read as "Unknown". */
export function fmtNumber(value, countryCode = '') {
  return formatPartyNumber(value, countryCode, 'Unknown');
}

/**
 * The longest calling code the master recognises at the start of these digits.
 *
 * Longest wins because the codes nest: "1" is the United States and "1868" is
 * Trinidad and Tobago.
 */
function longestDialPrefix(digits) {
  let best = '';
  for (const country of COUNTRIES) {
    const code = country.dial.slice(1);
    if (digits.startsWith(code) && code.length > best.length && digits.length > code.length) {
      best = code;
    }
  }
  return best || null;
}

/** Two-digit STD codes for the Indian metros, which group as 80 3179 2130. */
const METRO_STD = ['11', '20', '22', '33', '40', '44', '79', '80'];

/**
 * The same number with spaces, for the header and the call bands.
 *
 * `preferLandline` groups an Indian ten-digit number as a metro landline.
 * 80xxxxxxxx is either a Bengaluru landline or a mobile in the 80 series, and
 * the number alone cannot say. Pass it for the support line. Leave it off for
 * a caller. A wrong guess is only cosmetic.
 */
export function fmtNumberSpaced(value, countryCode = '', options: { preferLandline?: boolean } = {}) {
  const { preferLandline = false } = options;

  const raw = String(value ?? '').trim();
  if (raw === '') return 'not configured';

  const e164 = fmtNumber(raw, countryCode);
  if (!e164.startsWith('+')) return e164;

  const digits = e164.slice(1);

  if (digits.length === 12 && digits.startsWith('91')) {
    const national = digits.slice(2);
    const landline = preferLandline && METRO_STD.includes(national.slice(0, 2));
    const grouped = landline
      ? `${national.slice(0, 2)} ${national.slice(2, 6)} ${national.slice(6)}`
      : `${national.slice(0, 5)} ${national.slice(5)}`;
    return `+91 ${grouped}`;
  }

  if (digits.length === 11 && digits.startsWith('1')) {
    const n = digits.slice(1);
    return `+1 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
  }

  const dial = longestDialPrefix(digits);
  if (dial) return `+${dial} ${digits.slice(dial.length)}`;

  const chunks = [];
  for (let end = digits.length; end > 0; end -= 4) {
    chunks.unshift(digits.slice(Math.max(0, end - 4), end));
  }
  return `+${chunks.join(' ')}`;
}

/**
 * Split a stored E.164 number into the calling code and the national number,
 * so the contact form can show the code in the picker. Unrecognised numbers
 * stay whole.
 */
export function splitE164(value) {
  const e164 = fmtNumber(value, '');
  if (!e164.startsWith('+')) return { dial: '', national: String(value ?? '') };

  const digits = e164.slice(1);
  const code = longestDialPrefix(digits);
  if (!code) return { dial: '', national: e164 };
  return { dial: `+${code}`, national: digits.slice(code.length) };
}
