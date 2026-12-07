import { useCallback, useMemo, useRef, useState } from 'react';
import CallsTable from './CallsTable.tsx';
import RecordingBar from './RecordingBar.tsx';
import SearchBox from './SearchBox.tsx';
import Pagination from './Pagination.tsx';
import { usePagination } from '../lib/usePagination.ts';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { matchesQuery } from '../lib/call-filter.ts';

const PER_PAGE = 20;

/**
 * How many rows "Recent" shows.
 *
 * The console already has every call the API returned, so without a cap
 * Recent and All would be the same list. The cap matches the page size, so
 * each view is one page tall.
 */
const RECENT_LIMIT = 20;

const VIEWS = [
  { key: 'recent', label: 'Recent' },
  { key: 'recorded', label: 'Recorded' },
  { key: 'all', label: 'All' },
];

const EMPTY_MESSAGE = {
  recent: 'No calls yet. Dial the support number to see it appear here.',
  recorded: 'No recordings yet. A recording appears a few seconds after the call ends.',
  all: 'No calls yet. Dial the support number to see it appear here.',
};

/**
 * Recent / Recorded / All, with search, the shared player, and the pager.
 *
 * The player is pinned to the bottom of the window, outside the table, so a
 * poll can rebuild the rows without stopping playback.
 */
export default function RecentActivity({ calls, updatedAt, countryCode }) {
  const { lookup } = useContactsContext();
  const [nowPlaying, setNowPlaying] = useState(null);
  const [view, setView] = useState('recent');
  const [query, setQuery] = useState('');
  const segRefs = useRef([]);

  const searching = query.trim() !== '';

  const inView = useMemo(() => {
    if (view === 'recorded') return calls.filter((call) => Boolean(call.recordingUrl));
    return calls;
  }, [calls, view]);

  const visible = useMemo(() => {
    const matched = searching
      ? inView.filter((call) => matchesQuery(call, query, lookup))
      : inView;
    // A search has to see past the Recent cap, or matches further down never appear.
    if (view === 'recent' && !searching) return matched.slice(0, RECENT_LIMIT);
    return matched;
  }, [inView, query, searching, view, lookup]);

  const pages = usePagination(visible, PER_PAGE, `${view}|${query}`);

  /**
   * Arrow keys move between segments. Only the selected segment is in the
   * tab order, so Tab skips the whole control.
   */
  const onSegKeyDown = useCallback((event) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();

    const current = VIEWS.findIndex((v) => v.key === view);
    const next = (current + step + VIEWS.length) % VIEWS.length;
    setView(VIEWS[next].key);
    const node = segRefs.current[next];
    if (node) node.focus();
  }, [view]);

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Recent activity</h2>
          <div className="panel-actions">
            <SearchBox
              value={query}
              onChange={setQuery}
              placeholder="Search name, number or outcome"
            />

            <div className="seg" role="tablist" aria-label="Call views">
              {VIEWS.map((item, index) => {
                const selected = item.key === view;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    id={`seg-${item.key}`}
                    aria-selected={selected}
                    aria-controls="callsPanel"
                    tabIndex={selected ? 0 : -1}
                    ref={(node) => {
                      segRefs.current[index] = node;
                    }}
                    className={`seg-item${selected ? ' seg-on' : ''}`}
                    onClick={() => setView(item.key)}
                    onKeyDown={onSegKeyDown}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <span className="muted">
              {updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : ''}
            </span>
          </div>
        </div>

        <CallsTable
          calls={pages.visible}
          countryCode={countryCode}
          onPlay={setNowPlaying}
          playingUuid={nowPlaying ? nowPlaying.uuid : null}
          id="callsPanel"
          role="tabpanel"
          labelledBy={`seg-${view}`}
          emptyMessage={
            searching ? `No calls match “${query.trim()}”.` : EMPTY_MESSAGE[view]
          }
        />

        {nowPlaying ? (
          <div className="player-dock">
            <RecordingBar
              key={nowPlaying.uuid}
              call={nowPlaying}
              countryCode={countryCode}
              onClose={() => setNowPlaying(null)}
            />
          </div>
        ) : null}
      </section>

      <Pagination
        page={pages.page}
        totalPages={pages.totalPages}
        onPage={pages.setPage}
      />
    </>
  );
}
