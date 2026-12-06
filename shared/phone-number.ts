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
