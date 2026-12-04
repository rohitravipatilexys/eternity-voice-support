import { useEffect, useState } from 'react';

/**
 * Subscribe to a CSS media query from React.
 *
 * This exists because the tables need DIFFERENT stacking thresholds — the
 * call table's seven columns need 853px and stack below 920, the phone
 * book's four need far less and hold to 768. Expressing that in CSS alone
 * would mean two near-identical blocks of stacking rules kept in sync by
 * hand. Deciding in JS keeps one block of CSS and puts each threshold next to
 * the table that determines it.
 */
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;

    const mql = window.matchMedia(query);
    // Re-read on subscribe: the width may have changed between the first
    // render and this effect, and on a query change we need the new answer.
    setMatches(mql.matches);

    const onChange = (event) => setMatches(event.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}
