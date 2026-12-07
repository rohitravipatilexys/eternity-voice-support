import { useCallback, useState } from 'react';
import { countryFor, defaultCountry } from './countries.ts';
import { dialTarget } from './phone-format.ts';

/**
 * The number being typed, and the country it will be dialled as.
 *
 * The console card and the call dialog both use this. The number is resolved
 * here, in the browser, because the server only knows its own configured
 * calling code. The country is that configured code — there is no picker —
 * so a bare national number is always promoted with it.
 */
export function useDialEntry(countryCode = '') {
  const [target, setTarget] = useState('');
  const [iso, setIso] = useState(() => defaultCountry(countryCode).iso2);

  const country = countryFor(iso, countryCode);
  const resolved = dialTarget(target, country.dial);
  const typedDigits = String(target).replace(/[^0-9]/g, '');

  const press = useCallback((key) => {
    setTarget((typedSoFar) => typedSoFar + key);
  }, []);

  /** Empty the field and put the picker back on the configured country. */
  const reset = useCallback(() => {
    setTarget('');
    setIso(defaultCountry(countryCode).iso2);
  }, [countryCode]);

  return { target, setTarget, country, resolved, typedDigits, press, reset };
}
