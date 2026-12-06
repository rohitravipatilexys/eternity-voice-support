/**
 * Promote a reported number using the configured calling code. An explicit
 * plus or an existing calling-code prefix is treated as international.
 * A national number that starts with the calling code is therefore ambiguous.
 */
export function toE164(value: unknown, countryCode: unknown = '') {
  const raw = String(value ?? '').trim();
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits === '') return '';
  if (raw.startsWith('+')) return `+${digits}`;

  const code = String(countryCode || '').replace(/[^0-9]/g, '');
  if (code === '' || (digits.startsWith(code) && digits.length > code.length)) {
    return `+${digits}`;
  }
  return `+${code}${digits.replace(/^0+/, '')}`;
}

/**
 * Use the last ten digits for caller lookup and contact duplicate checks.
 * Numbers from different countries can share a key. Dialing uses the full number.
 */
export function matchKey(value: unknown) {
  const digits = String(value ?? '').replace(/[^0-9]/g, '');
  return digits.slice(-10);
}

function sipUser(value: string): string | null {
  const stripped = value.trim().replace(/^sips?:/i, '');
  if (!stripped.includes('@')) return null;
  const user = stripped.split('@')[0].trim();
  return user === '' ? '' : user;
}

/** A SIP user that is this console's endpoint, not a telephone number. */
export const BROWSER_ENDPOINT_LABEL = 'Browser endpoint';

/**
 * A call participant as text.
 *
 * A numeric SIP user is the caller's number. A non-numeric SIP user is this
 * console's endpoint. "test" and "echo" stay as typed. `whenBlank` is what
 * the caller shows for a missing value: the screen says "Unknown", a CSV
 * cell stays empty.
 */
export function formatPartyNumber(value: unknown, countryCode: unknown = '', whenBlank = ''): string {
  if (value == null || String(value).trim() === '') return whenBlank;
  const s = String(value).trim();
  if (/^(test|echo)$/i.test(s)) return s.toLowerCase();

  const user = sipUser(s);
  if (user !== null) {
    if (user === '') return whenBlank;
    return /^\+?[0-9]+$/.test(user) ? toE164(user, countryCode) : BROWSER_ENDPOINT_LABEL;
  }

  if (/^\+?[0-9][0-9\s()-]*$/.test(s)) return toE164(s, countryCode);
  return s;
}
