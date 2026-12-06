import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import NumberField, { countryFor } from './NumberField.tsx';
import Keypad from './Keypad.tsx';
import { useDialog } from '../lib/useDialog.ts';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { matchesContact } from '../lib/contact-search.ts';
import { dialTarget, fmtNumberSpaced } from '../lib/phone-format.ts';
import { defaultCountry } from '../lib/countries.ts';

/** How many contacts the picker lists before it asks you to narrow it down. */
const PICK_LIMIT = 50;

/**
 * Floating call button plus its dialog.
 *
 * The button is disabled whenever a call is ringing in or connected: dialling
 * out mid-call tears down the call already in progress, so the control is taken
 * away rather than left to misfire. The tooltip and the accessible name both
 * say why, so it is never just mysteriously dead.
 *
 * Three tabs, in the order they are reached for: a contact by name, a number
 * typed out, a self-test. Contacts sit inside this dialog rather than only on
 * the phone-book page because this is the control an agent already has open
 * when they want to call someone — sending them to another page to find a
 * number and back again to dial it is two navigations for one call.
 */
export default function DialLauncher({
  busy,
  dialing,
  hint,
  countryCode = '',
  onDial,
  onClearHint,
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('contacts');
  const [target, setTarget] = useState('');
  const [pickQuery, setPickQuery] = useState('');
  /* The configured code decides where the picker starts; the master falls back
     to India when the server has nothing usable to offer. */
  const [iso, setIso] = useState(() => defaultCountry(countryCode).iso2);

  const { contacts } = useContactsContext();

  const fabRef = useRef(null);
  const modalRef = useRef(null);
  const inputRef = useRef(null);
  const lastFocused = useRef(null);

  const close = useCallback(() => {
    setOpen(false);
    // Put focus back where it came from. If that is unknown or the body —
    // which happens when the dialog was closed by a call arriving — fall back
    // to the button, so keyboard users are never dumped at the top of the page.
    const previous = lastFocused.current;
    const destination =
      previous && previous.focus && previous !== document.body && document.contains(previous)
        ? previous
        : fabRef.current;
    if (destination && destination.focus) destination.focus();
    lastFocused.current = null;
  }, []);

  const openWith = useCallback(
    (which) => {
      lastFocused.current = document.activeElement;
      setTab(which);
      // Always open on empty fields, and back on the default country. All of
      // it belongs to a finished call, and a stale value sitting in the box is
      // one Enter away from dialling something nobody asked for — a stale
      // country most of all, since it changes the number without looking
      // like it did.
      setTarget('');
      setPickQuery('');
      setIso(defaultCountry(countryCode).iso2);
      setOpen(true);
      if (onClearHint) onClearHint();
    },
    [onClearHint, countryCode],
  );

  /**
   * An empty phone book has nothing to show, so the dialog opens on the keypad
   * instead of a blank list. Checked on open rather than stored, because a
   * contact added mid-session should change where it opens next time.
   */
  const openDialog = useCallback(() => {
    openWith(contacts.length ? 'contacts' : 'dial');
  }, [openWith, contacts.length]);

  // A call landing takes the dialog away — the banners are what matters now.
  useEffect(() => {
    if (busy && open) close();
  }, [busy, open, close]);

  // Focus the field the chosen tab starts in, so typing works straight away.
  useEffect(() => {
    if (!open) return;
    const find = (sel) => (modalRef.current ? modalRef.current.querySelector(sel) : null);
    const node =
      tab === 'dial' ? inputRef.current : tab === 'contacts' ? find('#pickSearch') : find('#tabDiag');
    if (node) node.focus();
  }, [open, tab]);

  useDialog(open, close, modalRef);

  function submit(event) {
    event.preventDefault();
    onDial(resolved);
  }

  /**
   * Dial the keyword directly without writing it into the Number field. The
   * PHP original had to put it there because it drove the real input and then
   * dispatched a submit; here it only meant "echo" was left sitting in the
   * Dial tab afterwards.
   */
  function runDiagnostic(keyword) {
    onDial(keyword);
  }

  const isDial = tab === 'dial';
  const isPick = tab === 'contacts';

  const country = countryFor(iso, countryCode);
  const typed = target.trim();
  const typedDigits = typed.replace(/[^0-9]/g, '');

  /* Resolved here rather than left to the server, because the server only
     knows its own configured country code — picking Singapore and sending bare
     digits would have been promoted with +91 and rung the wrong country. */
  const resolved = dialTarget(target, country.dial);

  const matches = useMemo(
    () => (pickQuery.trim() === '' ? contacts : contacts.filter((c) => matchesContact(c, pickQuery))),
    [contacts, pickQuery],
  );
  const shownContacts = matches.slice(0, PICK_LIMIT);

  const title = isDial ? 'Make a call' : isPick ? 'Contacts' : 'Diagnostics';

  return (
    <>
      <button
        type="button"
        className="fab"
        ref={fabRef}
        disabled={busy}
        onClick={openDialog}
        aria-label={busy ? 'Not available during a call' : 'Make a call'}
        title={busy ? 'Finish the current call first' : 'Make a call'}
        aria-haspopup="dialog"
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L8.1 9.5a16 16 0 0 0 6 6l1.1-1.1a2 2 0 0 1 2.1-.5c.8.3 1.7.5 2.6.6a2 2 0 0 1 1.7 2z" />
          <line x1="19" y1="2" x2="19" y2="8" />
          <line x1="16" y1="5" x2="22" y2="5" />
        </svg>
      </button>

      {open ? (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            // the backdrop itself, not a click that started inside the dialog
            if (event.target === event.currentTarget) close();
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={modalRef}>
            <div className="modal-head">
              <h2>{title}</h2>
              <button type="button" className="modal-x" onClick={close} aria-label="Close">
                &times;
              </button>
            </div>

            <div className="modal-tabs" role="tablist" aria-label="Call options">
              <button
                type="button"
                className={`modal-tab${isPick ? ' modal-tab-on' : ''}`}
                role="tab"
                aria-selected={isPick}
                onClick={() => setTab('contacts')}
              >
                Contacts
              </button>
              <button
                type="button"
                className={`modal-tab${isDial ? ' modal-tab-on' : ''}`}
                role="tab"
                aria-selected={isDial}
                onClick={() => setTab('dial')}
              >
                Keypad
              </button>
              <button
                type="button"
                id="tabDiag"
                className={`modal-tab${!isDial && !isPick ? ' modal-tab-on' : ''}`}
                role="tab"
                aria-selected={!isDial && !isPick}
                onClick={() => setTab('diag')}
              >
                Diagnostics
              </button>
            </div>

            <div className="modal-body">
              {isPick ? (
                <div role="tabpanel">
                  {contacts.length === 0 ? (
                    <p className="field-note muted" style={{ marginTop: 0 }}>
                      The phone book is empty.{' '}
                      <Link to="/contacts" onClick={close}>
                        Add a contact
                      </Link>{' '}
                      and they will be one click away from here.
                    </p>
                  ) : (
                    <>
                      <input
                        id="pickSearch"
                        className="text-field"
                        type="search"
                        placeholder="Search name, number or company"
                        aria-label="Search contacts"
                        autoComplete="off"
                        value={pickQuery}
                        onChange={(event) => setPickQuery(event.target.value)}
                      />

                      {shownContacts.length === 0 ? (
                        <p className="field-note muted">No contact matches “{pickQuery.trim()}”.</p>
                      ) : (
                        <ul className="pick-list">
                          {shownContacts.map((contact) => (
                            <li key={contact.id}>
                              {/* One button per contact, not a row with a
                                  separate call control: in this dialog there is
                                  only one thing to do with a contact. */}
                              <button
                                type="button"
                                className="pick"
                                disabled={dialing}
                                onClick={() => onDial(contact.number)}
                              >
                                <span className="pick-main">
                                  <span className="pick-name">{contact.name}</span>
                                  {contact.company ? (
                                    <span className="pick-org">{contact.company}</span>
                                  ) : null}
                                </span>
                                <span className="pick-num">
                                  {fmtNumberSpaced(contact.number, countryCode)}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}

                      <p className="field-note muted">
                        {matches.length > PICK_LIMIT
                          ? `Showing ${PICK_LIMIT} of ${matches.length} — keep typing to narrow it down. `
                          : null}
                        <Link to="/contacts" onClick={close}>
                          Manage the phone book
                        </Link>
                      </p>
                    </>
                  )}
                </div>
              ) : isDial ? (
                <div role="tabpanel">
                  <label className="field-label" htmlFor="dialTarget">
                    Number
                  </label>
                  {/* Stacked rather than one row, now that the pad is between
                      the field and the button: the reference's Dial card has
                      the same three things in the same order, and a Call
                      button beside the field would have left the pad hanging
                      under a half-width box. */}
                  <form className="dial-stack" onSubmit={submit}>
                    <NumberField
                      id="dialTarget"
                      value={target}
                      onChange={setTarget}
                      country={country}
                      onCountry={setIso}
                      inputRef={inputRef}
                      labelBase="Number to call"
                    />
                    <Keypad
                      onPress={(key) => setTarget((typedSoFar) => typedSoFar + key)}
                      disabled={dialing}
                      label="Dial pad"
                    />
                    <button type="submit" className="btn btn-call btn-lg" disabled={dialing}>
                      {dialing ? 'Calling…' : 'Call'}
                    </button>
                  </form>
                  <p className="field-note muted">
                    {typedDigits !== '' ? (
                      <>
                        Will dial{' '}
                        <strong className="dial-preview">
                          {fmtNumberSpaced(resolved, country.dial)}
                        </strong>
                        .{' '}
                      </>
                    ) : null}
                    While the account is on trial, the number must be verified under Sandbox
                    Numbers.
                  </p>
                </div>
              ) : (
                <div role="tabpanel">
                  <p className="field-note muted" style={{ marginTop: 0 }}>
                    Check your audio without involving a second person.
                  </p>
                  <div className="diag-actions">
                    <button
                      type="button"
                      className="diag-btn"
                      disabled={dialing}
                      onClick={() => runDiagnostic('test')}
                    >
                      <span className="diag-name">test</span>
                      <span className="diag-desc">Plivo speaks to you — proves you can hear</span>
                    </button>
                    <button
                      type="button"
                      className="diag-btn"
                      disabled={dialing}
                      onClick={() => runDiagnostic('echo')}
                    >
                      <span className="diag-name">echo</span>
                      <span className="diag-desc">Records and plays back — proves your mic works</span>
                    </button>
                  </div>
                </div>
              )}

              <p className={`dial-hint muted${hint.error ? ' err' : ''}`}>{hint.text}</p>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
