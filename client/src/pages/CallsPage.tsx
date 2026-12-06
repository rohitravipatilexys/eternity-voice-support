import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell.tsx';
import CallsTable from '../components/CallsTable.tsx';
import RecordingBar from '../components/RecordingBar.tsx';
import SearchBox from '../components/SearchBox.tsx';
import Pagination from '../components/Pagination.tsx';
import { useCalls } from '../lib/useCalls.ts';
import { usePlivoContext } from '../lib/PlivoProvider.tsx';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { usePagination } from '../lib/usePagination.ts';
import { countBuckets, matchesFilter, matchesQuery } from '../lib/format.ts';

/** Rows per page, once a filter has more than this. */
const PER_PAGE = 20;

/** Validated against this list — an unknown ?filter= falls back to "all". */
const FILTERS = {
  all: 'All calls',
  ringing: 'Ringing now',
  'in-progress': 'In progress',
  completed: 'Handled',
  missed: 'Missed',
  recorded: 'Recorded',
};

/**
 * Filtered history with inline recording playback.
 *
 * Polls more slowly than the console — this is a review screen, not a live
 * one — and stops entirely while a recording is playing, so the table is not
 * rebuilt underneath the player.
 */
export default function CallsPage({ creds, onSignOut }) {
  /* The history page is a signed-in page like any other, so a call can arrive
     while the agent is reading it. It shares the app-wide registration rather
     than opening one of its own. */
  const { plivo, alerts, countryCode } = usePlivoContext();

  /* The phone book, so the search can match the names the table shows. */
  const { lookup } = useContactsContext();

  const [params] = useSearchParams();
  /* The call loaded in the player under the table, or null. */
  const [nowPlaying, setNowPlaying] = useState(null);
  const [query, setQuery] = useState('');

  const requested = params.get('filter') || 'all';
  const filter = Object.prototype.hasOwnProperty.call(FILTERS, requested) ? requested : 'all';

  const { calls, updatedAt } = useCalls({
    enabled: true,
    intervalMs: 5000,
    onUnauthorised: onSignOut,
  });

  const counts = countBuckets(calls);
  const searching = query.trim() !== '';

  /* The chip counts stay as totals for each filter rather than following the
     search — a chip that said "Handled 0" mid-search would read as "there are
     none", when it means "none match what you typed". The match count lives in
     the search field instead. */
  const inFilter = useMemo(
    () => calls.filter((call) => matchesFilter(call, filter)),
    [calls, filter],
  );

  const rows = useMemo(
    () => (searching ? inFilter.filter((call) => matchesQuery(call, query, lookup)) : inFilter),
    [inFilter, query, searching, lookup],
  );

  const pages = usePagination(rows, PER_PAGE, `${filter}|${query}`);

  /* The player sits outside the table now, so changing page no longer
     interrupts it — and the poll no longer has to pause for it either. */

  return (
    <AppShell
      title="Call history"
      subtitle={FILTERS[filter]}
      creds={creds}
      registration={plivo.registration}
      alerts={alerts}
      onSignOut={onSignOut}
    >
        <nav className="filters" aria-label="Filter calls">
          {Object.entries(FILTERS).map(([key, label]) => (
            <Link
              key={key}
              // The key doubles as the colour modifier: chip-ringing, chip-missed…
              className={`chip chip-${key}${key === filter ? ' chip-on' : ''}`}
              to={`/calls?filter=${encodeURIComponent(key)}`}
            >
              {/* The dot carries the same colour as the matching stat card, so
                  the filters and the counters read as one system. "All calls"
                  has none — it is not a status. */}
              {key === 'all' ? null : <span className="chip-dot" aria-hidden="true" />}
              {label}
              <span className="chip-count">{counts[key] ?? 0}</span>
            </Link>
          ))}
        </nav>

        <section className="panel">
          <div className="panel-head">
            <h2>{FILTERS[filter]}</h2>
            <div className="panel-actions">
              <SearchBox
                value={query}
                onChange={setQuery}
                placeholder="Search name, number or outcome"
              />
              <span className="muted">
                {updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Loading…'}
              </span>
            </div>
          </div>

          <CallsTable
            calls={pages.visible}
            countryCode={countryCode}
            onPlay={setNowPlaying}
            playingUuid={nowPlaying ? nowPlaying.uuid : null}
            emptyMessage={
              searching ? `No calls match “${query.trim()}”.` : 'Nothing here yet.'
            }
          />

          {nowPlaying ? (
            <div className="panel-foot">
              <RecordingBar
                key={nowPlaying.uuid}
                call={nowPlaying}
                countryCode={countryCode}
                onClose={() => setNowPlaying(null)}
              />
            </div>
          ) : null}
        </section>

        {/* Below the card, the way antd places it under a table. */}
      <Pagination
        page={pages.page}
        totalPages={pages.totalPages}
        onPage={pages.setPage}
      />
    </AppShell>
  );
}
