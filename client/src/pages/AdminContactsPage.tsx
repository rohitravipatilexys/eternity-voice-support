import { useEffect, useMemo, useState } from 'react';
import AppShell from '../components/AppShell.tsx';
import SearchBox from '../components/SearchBox.tsx';
import { api } from '../lib/api.ts';
import { useMediaQuery } from '../lib/useMediaQuery.ts';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { matchesContact } from '../lib/contact-search.ts';
import { fmtNumberSpaced } from '../lib/phone-format.ts';
import { fmtIstShort } from '../lib/time-format.ts';

const STACK_BELOW = '(max-width: 767.98px)';

/**
 * The phone book as the admin sees it: the list, and what has been done to it.
 *
 * View only, and not by hiding buttons — the server refuses a write from an
 * admin session whatever the page sends. The reference marks this with a tag
 * in the card header rather than leaving the reader to notice the absence of
 * controls, which is the better way round: an empty Actions column looks like
 * a page that is still loading.
 */
export default function AdminContactsPage({ creds, onSignOut }) {
  const { contacts, loading, error } = useContactsContext();
  const [query, setQuery] = useState('');
  const [changes, setChanges] = useState([]);
  const [changesError, setChangesError] = useState('');

  const stacked = useMediaQuery(STACK_BELOW);

  useEffect(() => {
    let cancelled = false;
    api
      .contactLog()
      .then((body) => {
        if (!cancelled) setChanges(body.entries || []);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) onSignOut();
        else setChangesError(err.message || 'Could not load the change history.');
      });
    return () => {
      cancelled = true;
    };
  }, [onSignOut]);

  const rows = useMemo(
    () => (query.trim() === '' ? contacts : contacts.filter((c) => matchesContact(c, query))),
    [contacts, query],
  );

  function emptyMessage() {
    if (loading) return 'Loading…';
    if (error) return error;
    if (query.trim() !== '') return `No contacts match “${query.trim()}”.`;
    return 'The phone book is empty.';
  }

  return (
    <AppShell
      title="Phone book"
      subtitle={`${contacts.length} contact${contacts.length === 1 ? '' : 's'}`}
      creds={creds}
      onSignOut={onSignOut}
    >
      <div className="book book-aside">
        <div className="book-main">
          <section className="panel">
            <div className="panel-head">
              <h2>
                Contacts <span className="pill pill-grey">View only</span>
              </h2>
              <div className="panel-actions">
                <SearchBox
                  value={query}
                  onChange={setQuery}
                  placeholder="Search name, firm or number"
                  ariaLabel="Search contacts"
                />
              </div>
            </div>

            <div className={`table-wrap${stacked ? ' stacked' : ''}`}>
              <table className="calls contacts">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Firm</th>
                    <th scope="col">Phone number</th>
                    <th scope="col">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr className="empty">
                      <td colSpan={4}>{emptyMessage()}</td>
                    </tr>
                  ) : (
                    rows.map((contact) => (
                      <tr key={contact.id}>
                        <td data-label="Name">
                          <span className="contact-name">{contact.name}</span>
                        </td>
                        <td data-label="Firm">{contact.company || '—'}</td>
                        <td className="num" data-label="Phone number">
                          {fmtNumberSpaced(contact.number, creds.countryCode)}
                        </td>
                        <td className="contact-note" data-label="Note">
                          {contact.notes || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* The reference puts the history beside the list, in the same column
            the dealer's edit card occupies. Same place, different job: one
            page changes the book, the other says who changed it. */}
        <section className="panel contact-panel" aria-label="Change history">
          <div className="panel-head">
            <h2>Change history</h2>
          </div>

          <div className="panel-body change-log">
            {changesError ? <p className="field-note muted">{changesError}</p> : null}

            {!changesError && changes.length === 0 ? (
              <p className="field-note muted">
                Nothing has been changed since this console started keeping a record.
              </p>
            ) : null}

            <ul className="change-list">
              {changes.map((entry) => (
                <li key={entry.id}>
                  <span className="change-when">{fmtIstShort(entry.at)}</span>
                  <span className="change-what">
                    <b>{entry.name || 'A contact'}</b>: {entry.detail}
                  </span>
                  <span className="change-who">{entry.user}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
