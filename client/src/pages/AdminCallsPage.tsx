import { useMemo, useState } from 'react';
import AppShell from '../components/AppShell.tsx';
import CallsTable from '../components/CallsTable.tsx';
import SearchBox from '../components/SearchBox.tsx';
import Pagination from '../components/Pagination.tsx';
import RecordingBar from '../components/RecordingBar.tsx';
import { useCalls } from '../lib/useCalls.ts';
import { usePagination } from '../lib/usePagination.ts';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { downloadCsv } from '../lib/csv.ts';
import {
  callDuration,
  fmtDuration,
  fmtIst,
  fmtNumber,
  isOutbound,
  matchesQuery,
  otherParty,
  outcomeOf,
  recordingStateOf,
} from '../lib/format.ts';

const PER_PAGE = 20;

/**
 * Every call, for the admin — the reference's "All calls" screen.
 *
 * The same table the dealer reads, with the number as a column of its own.
 * The dealer does not need it: they recognise their own contacts and the name
 * is enough. An admin reading somebody else's day does need it, and the
 * reference has that column for exactly that reason.
 *
 * No dialler, no floating button and no phone book beside it. This role reads.
 */
export default function AdminCallsPage({ creds, onSignOut }) {
  const { lookup } = useContactsContext();
  const [query, setQuery] = useState('');
  const [nowPlaying, setNowPlaying] = useState(null);

  const { calls, updatedAt } = useCalls({
    enabled: true,
    intervalMs: 5000,
    onUnauthorised: onSignOut,
  });

  const searching = query.trim() !== '';

  const rows = useMemo(
    () => (searching ? calls.filter((call) => matchesQuery(call, query, lookup)) : calls),
    [calls, query, searching, lookup],
  );

  const pages = usePagination(rows, PER_PAGE, query);

  /**
   * The call list as a file.
   *
   * Everything that matches the search, not just the page on screen — the
   * pager is a reading convenience and a download that honoured it would
   * quietly give you twenty rows when you asked for the lot.
   */
  function download() {
    const header = [
      'Call ID',
      'Date and time (IST)',
      'Direction',
      'Contact',
      'Number',
      'Outcome',
      'Duration',
      'Recording',
    ];

    const body = rows.map((call) => {
      const party = otherParty(call);
      const contact = lookup(party);
      return [
        call.uuid,
        fmtIst(call.startedAt),
        isOutbound(call) ? 'Outgoing' : 'Incoming',
        contact ? contact.name : '',
        fmtNumber(party, creds.countryCode),
        outcomeOf(call).label,
        fmtDuration(callDuration(call)),
        recordingStateOf(call).label,
      ];
    });

    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`eternity-calls-${stamp}.csv`, [header, ...body]);
  }

  return (
    <AppShell
      title="All calls"
      subtitle={updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Loading…'}
      creds={creds}
      onSignOut={onSignOut}
    >
      <section className="panel">
        <div className="panel-head">
          <h2>All calls</h2>
          <div className="panel-actions">
            <SearchBox
              value={query}
              onChange={setQuery}
              placeholder="Search name, number or outcome"
            />
            <button
              type="button"
              className="btn-add"
              onClick={download}
              disabled={rows.length === 0}
            >
              Download call list (CSV)
            </button>
          </div>
        </div>

        <CallsTable
          calls={pages.visible}
          countryCode={creds.countryCode}
          showNumber
          onPlay={setNowPlaying}
          playingUuid={nowPlaying ? nowPlaying.uuid : null}
          emptyMessage={searching ? `No calls match “${query.trim()}”.` : 'Nothing here yet.'}
        />

        {nowPlaying ? (
          <div className="panel-foot">
            <RecordingBar
              key={nowPlaying.uuid}
              call={nowPlaying}
              countryCode={creds.countryCode}
              onClose={() => setNowPlaying(null)}
            />
          </div>
        ) : null}
      </section>

      <Pagination page={pages.page} totalPages={pages.totalPages} onPage={pages.setPage} />
    </AppShell>
  );
}
