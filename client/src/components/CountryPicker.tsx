import { useEffect, useMemo, useRef, useState } from 'react';
import { COUNTRIES, searchCountries } from '../lib/countries.ts';

/**
 * The calling code in front of the number, and the list behind it.
 *
 * This replaces an earlier picker that was a native <select> stretched
 * transparent across the whole field. That bought the platform's list
 * handling for nothing, and cost the field: on the large dial card the
 * invisible select covered the number too, so a click opened the country
 * list and the keyboard never reached the digits. It was removed rather than
 * fixed, which left the console unable to dial anywhere but one country.
 *
 * So the trigger here is a real button, sized to the code it shows and
 * nothing more. The list is a popover of our own with a search box, because
 * 240 rows is too many to scroll and the thing an agent knows is the name or
 * the code — not the position. Typing filters on both.
 *
 * The one rule this control must never break: it owns the prefix box, and
 * the number input beside it owns everything else. Nothing here is allowed
 * to sit over the digits.
 */
export default function CountryPicker({ country, onCountry, label = 'Country calling code' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => searchCountries(query), [query]);

  /* Opening lands on the country already in use, not on the top of the list,
     so Enter straight after opening changes nothing. */
  function openList() {
    const at = COUNTRIES.findIndex((c) => c.iso2 === country.iso2);
    setQuery('');
    setActive(at < 0 ? 0 : at);
    setOpen(true);
  }

  function choose(picked) {
    onCountry(picked.iso2);
    setOpen(false);
    if (triggerRef.current) triggerRef.current.focus();
  }

  function dismiss() {
    setOpen(false);
    if (triggerRef.current) triggerRef.current.focus();
  }

  // The search box is the point of opening; put the cursor in it.
  useEffect(() => {
    if (open && searchRef.current) searchRef.current.focus();
  }, [open]);

  // A new search starts at its best match rather than keeping a stale index.
  useEffect(() => {
    setActive(0);
  }, [query]);

  /* Keep the highlighted row on screen while the arrows move it. `block:
     'nearest'` scrolls the list only when the row has actually left it. */
  useEffect(() => {
    if (!open || !listRef.current) return;
    const row = listRef.current.children[active] as HTMLElement | undefined;
    if (row) row.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  /* Clicking anywhere else closes. pointerdown rather than click, so the
     list is gone before the click lands on whatever is underneath. */
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  /* Keys are handled here and stopped here. The dial pad is a dialog with
     its own Escape-to-close on the document: without stopPropagation, one
     Escape meant to shut the country list would shut the whole dialler. */
  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!matches.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((at) => (at + step + matches.length) % matches.length);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (matches[active]) choose(matches[active]);
    }
  }

  return (
    <span className="dial-cc" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="dial-cc-label dial-cc-trigger"
        aria-label={`${label}, currently ${country.name} ${country.dial}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? dismiss() : openList())}
      >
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
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open ? (
        <div className="cc-pop" onKeyDown={onKeyDown}>
          <input
            ref={searchRef}
            className="cc-search"
            type="text"
            value={query}
            placeholder="Search country or code"
            aria-label="Search countries"
            autoComplete="off"
            spellCheck="false"
            onChange={(event) => setQuery(event.target.value)}
          />

          {matches.length ? (
            <ul className="cc-list" role="listbox" ref={listRef} aria-label="Countries">
              {matches.map((match, index) => (
                <li
                  key={match.iso2}
                  role="option"
                  aria-selected={match.iso2 === country.iso2}
                  className={`cc-option${index === active ? ' is-active' : ''}${
                    match.iso2 === country.iso2 ? ' is-current' : ''
                  }`}
                  /* Chosen on mousedown, not click: the outside-pointerdown
                     handler above would otherwise close the list first. */
                  onMouseDown={(event) => {
                    event.preventDefault();
                    choose(match);
                  }}
                  onMouseEnter={() => setActive(index)}
                >
                  <span className="cc-name">{match.name}</span>
                  <span className="cc-dial">{match.dial}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="cc-empty">No country matches “{query}”.</p>
          )}
        </div>
      ) : null}
    </span>
  );
}
