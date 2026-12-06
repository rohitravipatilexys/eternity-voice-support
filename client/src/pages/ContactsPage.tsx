import type { Contact } from '../../../shared/contracts.ts';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell.tsx';
import SearchBox from '../components/SearchBox.tsx';
import Pagination from '../components/Pagination.tsx';
import ContactPanel from '../components/ContactPanel.tsx';
import { useMediaQuery } from '../lib/useMediaQuery.ts';
import { usePagination } from '../lib/usePagination.ts';
import { usePlivoContext } from '../lib/PlivoProvider.tsx';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { matchesContact } from '../lib/contact-search.ts';
import { fmtNumberSpaced } from '../lib/phone-format.ts';

/** Rows per page, the same count the call lists use. */
const PER_PAGE = 20;

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L8.1 9.5a16 16 0 0 0 6 6l1.1-1.1a2 2 0 0 1 2.1-.5c.8.3 1.7.5 2.6.6a2 2 0 0 1 1.7 2z" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

/** Four columns stop fitting at about the same width the call table does. */
const STACK_BELOW = '(max-width: 767.98px)';

/**
 * The phone book, in the two-column shape the reference mock-up uses: the list
 * on the left, and the contact being added or edited in a card beside it.
 *
 * The second column only exists while something is being edited; the rest of
 * the time the list has the width to itself. The mock-up shows the editing
 * state, which is the one that needed a layout — it does not follow that an
 * empty card should sit there the rest of the day.
 *
 * Calling a contact is possible from here, but the place an agent reaches for
 * mid-shift is the Contacts tab inside the call dialog — one control, already
 * open, already in front of them. This page is where the book is kept in order.
 */
export default function ContactsPage({ creds, onSignOut }) {
  const { plivo, alerts, countryCode } = usePlivoContext();
  const { contacts, loading, error, create, update, remove } = useContactsContext();

  const [params, setParams] = useSearchParams();

  const [query, setQuery] = useState('');
  /** null = no panel, 'new' = adding, otherwise the contact being edited. */
  const [editing, setEditing] = useState<Contact | 'new' | null>(() => (params.get('add') === null ? null : 'new'));

  /* The dashboard's "+ Add" arrives as ?add=1. Take it out of the URL once it
     has been acted on: left there, a refresh — or a back button — would
     reopen an empty form over whatever the agent had moved on to. */
  useEffect(() => {
    if (params.get('add') === null) return;
    const next = new URLSearchParams(params);
    next.delete('add');
    setParams(next, { replace: true });
  }, [params, setParams]);
  /** The row whose delete is awaiting a second click. */
  const [confirming, setConfirming] = useState(null);
  const [rowError, setRowError] = useState('');

  const stacked = useMediaQuery(STACK_BELOW);
  const searching = query.trim() !== '';

  const rows = useMemo(
    () => (searching ? contacts.filter((c) => matchesContact(c, query)) : contacts),
    [contacts, query, searching],
  );

  const pages = usePagination(rows, PER_PAGE, query);

  async function handleSave(fields) {
    if (editing === 'new') await create(fields);
    else await update(editing.id, fields);
    setEditing(null);
  }

  async function handleDelete(contact) {
    setRowError('');
    try {
      await remove(contact.id);
      // Deleting the row that is open in the panel would leave it editing a
      // contact that no longer exists.
      if (editing && editing !== 'new' && editing.id === contact.id) setEditing(null);
    } catch (err) {
      setRowError(err.message || 'Could not delete that contact.');
    } finally {
      setConfirming(null);
    }
  }

  function emptyMessage() {
    if (loading) return 'Loading…';
    if (error) return error;
    if (searching) return `No contacts match “${query.trim()}”.`;
    return 'No contacts yet. Add one and it will show up beside every call from that number.';
  }

  return (
    <AppShell
      title="Phone book"
      subtitle={`${contacts.length} contact${contacts.length === 1 ? '' : 's'}`}
      creds={creds}
      registration={plivo.registration}
      alerts={alerts}
      onSignOut={onSignOut}
    >
      <div className={`book${editing ? ' book-editing' : ''}`}>
        <div className="book-main">
          <section className="panel">
            <div className="panel-head">
              <h2>Contacts</h2>
              <div className="panel-actions">
                <SearchBox
                  value={query}
                  onChange={setQuery}
                  placeholder="Search name, firm or number"
                  ariaLabel="Search contacts"
                />
                <button type="button" className="btn-add" onClick={() => setEditing('new')}>
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  Add contact
                </button>
              </div>
            </div>

            {rowError ? (
              <p className="panel-error" role="alert">
                {rowError}
              </p>
            ) : null}

            <div className={`table-wrap${stacked ? ' stacked' : ''}`}>
              <table className="calls contacts">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Firm</th>
                    <th scope="col">Phone number</th>
                    <th scope="col">Note</th>
                    {/* The reference leaves this heading blank: the controls
                        under it name themselves. */}
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pages.visible.length === 0 ? (
                    <tr className="empty">
                      <td colSpan={5}>{emptyMessage()}</td>
                    </tr>
                  ) : (
                    pages.visible.map((contact) => {
                      const open =
                        editing && editing !== 'new' && editing.id === contact.id;
                      return (
                        <tr key={contact.id} className={open ? 'row-open' : undefined}>
                          <td data-label="Name">
                            <span className="contact-name">{contact.name}</span>
                          </td>
                          <td data-label="Firm">{contact.company || '—'}</td>
                          <td className="num" data-label="Phone number">
                            {fmtNumberSpaced(contact.number, countryCode)}
                          </td>
                          <td className="contact-note" data-label="Note">
                            {contact.notes || '—'}
                          </td>
                          <td data-label="Actions">
                            {confirming === contact.id ? (
                              /* The confirm replaces the actions in place
                                 rather than opening a dialog over them: it is
                                 one row, the name is already on screen beside
                                 it, and a modal for a two-field record is
                                 theatre. */
                              <span className="row-confirm">
                                <span className="row-confirm-text">Remove?</span>
                                <button
                                  type="button"
                                  className="row-btn row-btn-danger"
                                  onClick={() => handleDelete(contact)}
                                >
                                  Yes
                                </button>
                                <button
                                  type="button"
                                  className="row-btn"
                                  onClick={() => setConfirming(null)}
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <span className="row-actions">
                                <button
                                  type="button"
                                  className="icon-btn icon-btn-call"
                                  disabled={plivo.busy || plivo.dialing}
                                  onClick={() => plivo.dial(contact.number)}
                                  title={
                                    plivo.busy
                                      ? 'Finish the current call first'
                                      : `Call ${contact.name}`
                                  }
                                  aria-label={`Call ${contact.name}`}
                                >
                                  <PhoneIcon />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  onClick={() => setEditing(contact)}
                                  title={`Edit ${contact.name}`}
                                  aria-label={`Edit ${contact.name}`}
                                >
                                  <EditIcon />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn icon-btn-danger"
                                  onClick={() => setConfirming(contact.id)}
                                  title={`Delete ${contact.name}`}
                                  aria-label={`Delete ${contact.name}`}
                                >
                                  <TrashIcon />
                                </button>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <Pagination
            page={pages.page}
            totalPages={pages.totalPages}
            onPage={pages.setPage}
          />
        </div>

        {editing ? (
          <ContactPanel
            // Keyed so switching straight from one row's Edit to another's
            // rebuilds the fields instead of keeping the first person's values.
            key={editing === 'new' ? 'new' : editing.id}
            contact={editing === 'new' ? null : editing}
            countryCode={countryCode}
            onSave={handleSave}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </div>
    </AppShell>
  );
}
