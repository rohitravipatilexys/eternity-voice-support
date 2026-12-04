/**
 * Search field for the call tables.
 *
 * Filtering happens in the browser: both pages already hold the whole call
 * list from polling, so there is nothing to ask the server for and no reason
 * to debounce a few hundred rows.
 */
export default function SearchBox({
  value,
  onChange,
  placeholder = 'Search number, status or cause',
  ariaLabel = 'Search calls',
}) {
  const searching = value.trim() !== '';

  return (
    <div className="search">
      <svg
        className="search-icon"
        viewBox="0 0 24 24"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <line x1="16.5" y1="16.5" x2="21" y2="21" />
      </svg>

      <input
        type="search"
        className="search-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        spellCheck="false"
      />

      {searching ? (
        <button
          type="button"
          className="search-clear"
          onClick={() => onChange('')}
          aria-label="Clear search"
          title="Clear search"
        >
          &times;
        </button>
      ) : null}

    </div>
  );
}
