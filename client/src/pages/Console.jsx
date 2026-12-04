import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../components/AppShell.jsx';
import Stats from '../components/Stats.jsx';
import CallsTable from '../components/CallsTable.jsx';
import DialLauncher from '../components/DialLauncher.jsx';
import DialCard from '../components/DialCard.jsx';
import ContactsPanel from '../components/ContactsPanel.jsx';
import RecordingBar from '../components/RecordingBar.jsx';
import SearchBox from '../components/SearchBox.jsx';
import Pagination from '../components/Pagination.jsx';
import { useCalls } from '../lib/useCalls.js';
import { usePagination } from '../lib/usePagination.js';
import { usePlivoContext } from '../lib/PlivoProvider.jsx';
import { useContactsContext } from '../lib/ContactsProvider.jsx';
import { countBuckets, matchesQuery } from '../lib/format.js';

/** Rows per page, once a view has more than this. */
const PER_PAGE = 20;

/**
 * How many rows "Recent" shows.
 *
 * Without a limit "Recent" and "All" would be the same list — the console
 * already renders every call the API hands back — and a switcher whose
 * segments show identical data is worse than no switcher.
 *
 * The same 20 the pager uses, so the three views are one page deep each and
 * the card is the same height whichever is showing.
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

/** The live console: standing by, taking a call, and the recent history. */
export default function Console({ creds, onSignOut }) {
  // The registration lives in <PlivoProvider>, above the router, so it is not
  // torn down when the agent opens the call history.
  const { plivo, alerts, callVersion, countryCode } = usePlivoContext();

  /* The phone book, so the search can match the names the table shows. */
  const { lookup } = useContactsContext();

  /* The call whose recording is loaded in the bar under the table, or null.
     It lives outside the table, so the two-second poll can rebuild the rows
     underneath without interrupting playback — which is why this page no
     longer has to suspend polling at all. */
  const [nowPlaying, setNowPlaying] = useState(null);

  const { calls, updatedAt, refresh } = useCalls({
    enabled: true,
    intervalMs: 2000,
    onUnauthorised: onSignOut,
  });

  /* The SDK reports call changes as a counter rather than calling refresh
     directly, because it now outlives this page. Compared against a ref so a
     new `refresh` identity on a later render cannot re-trigger it. */
  const seenVersion = useRef(callVersion);
  useEffect(() => {
    if (seenVersion.current === callVersion) return;
    seenVersion.current = callVersion;
    refresh();
  });

  const counts = countBuckets(calls);

  /* ------------------------------------------------------ view switch */

  const [view, setView] = useState('recent');
  const [query, setQuery] = useState('');
  const segRefs = useRef([]);

  const searching = query.trim() !== '';

  /** The view's rows before the search is applied — the "of N" denominator. */
  const inView = useMemo(() => {
    if (view === 'recorded') return calls.filter((call) => Boolean(call.recordingUrl));
    return calls;
  }, [calls, view]);

  const visible = useMemo(() => {
    const matched = searching
      ? inView.filter((call) => matchesQuery(call, query, lookup))
      : inView;
    // The 10-row cap is what makes "Recent" different from "All" — but while
    // searching it would quietly hide matches further back in the list, which
    // is the opposite of what a search is for. So the cap lifts for a search
    // and the field reports how many matched.
    if (view === 'recent' && !searching) return matched.slice(0, RECENT_LIMIT);
    return matched;
  }, [inView, query, searching, view, lookup]);

  const pages = usePagination(visible, PER_PAGE, `${view}|${query}`);

  /* No reset when the view, the search or the page changes. The player is
     not in the table any more, so a recording keeps playing while the agent
     looks through the list for the next one — which is usually exactly what
     they are doing. */

  /**
   * Arrow keys move between segments, which is what a tablist is expected to
   * do — only the selected segment is in the tab order, so Tab skips past the
   * whole control rather than stopping at each of the three.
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

  async function handleSignOut() {
    // The SDK registration is dropped by usePlivo's cleanup when creds clear,
    // so Plivo stops ringing a browser that is no longer watching.
    await onSignOut();
  }

  return (
    /* has-fab reserves room at the bottom of the last card so the floating
       call button never sits on top of a row's Play link. Only this page has
       that button, and the button itself is fixed to the viewport, so it sits
       outside the shell rather than inside the content column. */
    <>
      <AppShell
        title="Calls"
        creds={creds}
        registration={plivo.registration}
        alerts={alerts}
        onSignOut={handleSignOut}
        contentClass="has-fab"
      >
        <Stats counts={counts} />

        {/* The reference's three-column work area: the dialler, the calls,
            and the phone book. Below 1600px the book moves under the dialler
            and the table takes the width back; below 1200px they stack. */}
        <div className="cols3">
          <DialCard
            countryCode={countryCode}
            busy={plivo.busy}
            dialing={plivo.dialing}
            hint={plivo.hint}
            onDial={plivo.dial}
            onClearHint={plivo.clearHint}
          />

          <div className="cols3-main">
        <section className="panel">
          <div className="panel-head">
            <h2>Recent activity</h2>
            <div className="panel-actions">
              <SearchBox
                value={query}
                onChange={setQuery}
                placeholder="Search name, number or outcome"
              />

              {/* Buttons, not links: these filter the table below in place and
                  never leave the page, so the control's behaviour matches the
                  segmented look. A tablist with one panel is the right shape —
                  same panel, different view of it. */}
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

          {/* Inside the card, under the table, where the reference puts it. */}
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

        {/* Below the card, not inside it — the panel keeps its own edges and
            the pager sits on the page the way antd places it under a table. */}
        <Pagination
          page={pages.page}
          totalPages={pages.totalPages}
          onPage={pages.setPage}
        />
          </div>

          <ContactsPanel countryCode={countryCode} busy={plivo.busy} onDial={plivo.dial} />
        </div>
      </AppShell>

      <DialLauncher
        busy={plivo.busy}
        countryCode={countryCode}
        dialing={plivo.dialing}
        hint={plivo.hint}
        onDial={plivo.dial}
        onClearHint={plivo.clearHint}
      />
    </>
  );
}
