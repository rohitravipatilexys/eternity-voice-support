import { useEffect, useMemo, useState } from 'react';
import AppShell from '../components/AppShell.tsx';
import SearchBox from '../components/SearchBox.tsx';
import Pagination from '../components/Pagination.tsx';
import { api } from '../lib/api.ts';
import { useMediaQuery } from '../lib/useMediaQuery.ts';
import { usePagination } from '../lib/usePagination.ts';
import { fmtIst } from '../lib/time-format.ts';

const PER_PAGE = 20;
const STACK_BELOW = '(max-width: 767.98px)';

/** Refused attempts are the rows worth noticing, so they are marked. */
function tone(event) {
  if (/failed/i.test(event)) return 'bad';
  if (/sign out/i.test(event)) return 'grey';
  if (/takeover/i.test(event)) return 'warn';
  return 'ok';
}

/**
 * Who signed in, from where, and when — the reference's Login logs screen.
 *
 * Read-only and admin-only, and there is no control on it that removes a row.
 * An audit trail the application offers to tidy up is not an audit trail, so
 * the only thing that ever drops an entry is the store's own cap on length.
 */
export default function LoginLogsPage({ creds, onSignOut }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const stacked = useMediaQuery(STACK_BELOW);

  useEffect(() => {
    let cancelled = false;
    api
      .loginLogs()
      .then((body) => {
        if (!cancelled) setEntries(body.entries || []);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) onSignOut();
        else setError(err.message || 'Could not load the login logs.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onSignOut]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === '') return entries;
    return entries.filter((e) =>
      [e.user, e.event, e.device, e.ip].filter(Boolean).join(' ').toLowerCase().includes(q),
    );
  }, [entries, query]);

  const pages = usePagination(rows, PER_PAGE, query);

  function emptyMessage() {
    if (loading) return 'Loading…';
    if (error) return error;
    if (query.trim() !== '') return `Nothing matches “${query.trim()}”.`;
    return 'No sign-ins recorded yet.';
  }

  return (
    <AppShell
      title="Login logs"
      subtitle={`${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`}
      creds={creds}
      onSignOut={onSignOut}
    >
      <section className="panel">
        <div className="panel-head">
          <h2>Sign-in activity</h2>
          <div className="panel-actions">
            <SearchBox
              value={query}
              onChange={setQuery}
              placeholder="Search user, event or address"
              ariaLabel="Search the login logs"
            />
          </div>
        </div>

        <div className={`table-wrap${stacked ? ' stacked' : ''}`}>
          <table className="calls">
            <thead>
              <tr>
                <th scope="col">Time (IST)</th>
                <th scope="col">User</th>
                <th scope="col">Event</th>
                <th scope="col">Device</th>
                <th scope="col">IP address</th>
              </tr>
            </thead>
            <tbody>
              {pages.visible.length === 0 ? (
                <tr className="empty">
                  <td colSpan={5}>{emptyMessage()}</td>
                </tr>
              ) : (
                pages.visible.map((entry) => (
                  <tr key={entry.id}>
                    <td data-label="Time">{fmtIst(entry.at)}</td>
                    <td data-label="User">
                      <span className="contact-name">{entry.user}</span>
                    </td>
                    <td data-label="Event">
                      <span className={`pill pill-${tone(entry.event)}`}>{entry.event}</span>
                    </td>
                    <td data-label="Device">{entry.device}</td>
                    <td className="num" data-label="IP address">
                      {entry.ip}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Pagination page={pages.page} totalPages={pages.totalPages} onPage={pages.setPage} />
    </AppShell>
  );
}
