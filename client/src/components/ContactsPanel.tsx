import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { matchesContact } from '../lib/contact-search.ts';
import { fmtNumberSpaced } from '../lib/phone-format.ts';

/**
 * How many rows fit before the column becomes a list to scroll rather than a
 * glance. Five is the reference's shape: the people called often are at the
 * top of an alphabetical book or one search away, and the rest live on the
 * phone book page, one click down.
 */
const LIMIT = 5;

/** "Asha Rao" -> "AR", "Rohit" -> "R". */
function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L8.1 9.5a16 16 0 0 0 6 6l1.1-1.1a2 2 0 0 1 2.1-.5c.8.3 1.7.5 2.6.6a2 2 0 0 1 1.7 2z" />
    </svg>
  );
}

/**
 * The phone book beside the call list, as the reference's third column.
 *
 * Read-only on purpose: one avatar, one name, one green button, and a link to
 * the page where the book is actually kept. The dashboard's job here is to
 * get a call started, and a column that also offered editing would be a
 * second, smaller version of a screen that already exists.
 */
export default function ContactsPanel({ countryCode = '', busy, onDial }) {
  const { contacts, loading, error } = useContactsContext();
  const [query, setQuery] = useState('');

  const matches = useMemo(
    () => (query.trim() === '' ? contacts : contacts.filter((c) => matchesContact(c, query))),
    [contacts, query],
  );

  const shown = matches.slice(0, LIMIT);

  function body() {
    if (loading) return <p className="field-note muted">Loading…</p>;
    if (error) return <p className="field-note muted">{error}</p>;

    if (contacts.length === 0) {
      return (
        <p className="field-note muted">
          No contacts yet. <Link to="/contacts">Add one</Link> and they will be one click from
          here.
        </p>
      );
    }

    if (shown.length === 0) {
      return <p className="field-note muted">No contact matches “{query.trim()}”.</p>;
    }

    return (
      <ul className="contact-list">
        {shown.map((contact) => (
          <li className="contact" key={contact.id}>
            <span className="avatar" aria-hidden="true">
              {initials(contact.name)}
            </span>
            <span className="contact-who">
              <b>{contact.name}</b>
              <span className="sub">
                {[contact.company, fmtNumberSpaced(contact.number, countryCode)]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <button
              type="button"
              className="icon-call"
              disabled={busy}
              onClick={() => onDial(contact.number)}
              title={busy ? 'Finish the current call first' : `Call ${contact.name}`}
              aria-label={`Call ${contact.name}`}
            >
              <PhoneIcon />
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="panel book-card" aria-label="Phone book">
      <div className="panel-head">
        <h2>Phone book</h2>
        {/* ?add=1 opens the contacts page with the form already up, so "+ Add"
            is one click rather than a click and then a hunt for the button. */}
        <Link className="panel-link" to="/contacts?add=1">
          + Add
        </Link>
      </div>

      <div className="panel-body contacts-panel">
        {contacts.length > 0 ? (
          <input
            type="search"
            className="text-field"
            placeholder="Search contacts"
            aria-label="Search the phone book"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        ) : null}

        {body()}

        {/* The way to the rest. It stays put whether or not the list is
            truncated, so the link does not appear and disappear as the agent
            types in the search box above it. */}
        {contacts.length > 0 ? (
          <div className="book-foot">
            <span className="book-rest">
              {matches.length > LIMIT
                ? `Showing ${LIMIT} of ${matches.length}`
                : `${matches.length} of ${contacts.length}`}
            </span>
            <Link className="panel-link" to="/contacts">
              View all →
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  );
}
