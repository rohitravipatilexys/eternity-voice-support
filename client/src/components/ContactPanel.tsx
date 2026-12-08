import { useEffect, useMemo, useRef, useState } from 'react';
import NumberField, { countryFor } from './NumberField.tsx';
import { dialTarget, fmtNumberSpaced, splitE164 } from '../lib/phone-format.ts';
import { countryByDial, defaultCountry } from '../lib/countries.ts';

/**
 * Add or edit one contact, as the card beside the list that the reference
 * mock-up shows.
 *
 * It was a modal over the table. The reference puts it in the second column
 * instead, and that is the better shape for this screen: editing a phone book
 * is a comparing job — is this the same Rao, does the firm match the row above
 * — and a dialog covers the list you are checking against. In a column the
 * list stays visible and the edit sits beside the row it came from.
 *
 * Mounted fresh each time it opens, keyed on the contact's id by the page, so
 * the fields start from the contact being edited with no reset logic to get
 * wrong. A panel that remembered the last person you edited is how someone
 * overwrites the wrong row.
 */
export default function ContactPanel({ contact, countryCode = '', onSave, onClose }) {
  const editing = Boolean(contact);
  const nameRef = useRef(null);

  /**
   * A stored number is E.164, but the field in front of the agent means "the
   * national number for the country on show". Split it back apart so editing
   * +919876543210 presents +91 beside the field and 9876543210 in the box, rather
   * than making them retype a country code they never typed in the first place.
   */
  const start = useMemo(() => {
    if (!contact) return { text: '', iso: defaultCountry(countryCode).iso2 };
    const { dial, national } = splitE164(contact.number);
    const country = dial ? countryByDial(dial) : null;
    // No recognised code: show the number whole and let the picker stand down.
    if (!country) return { text: String(contact.number || ''), iso: defaultCountry(countryCode).iso2 };
    return { text: national, iso: country.iso2 };
  }, [contact, countryCode]);

  const [name, setName] = useState(contact ? contact.name || '' : '');
  const [number, setNumber] = useState(start.text);
  const [iso, setIso] = useState(start.iso);
  const [company, setCompany] = useState(contact ? contact.company || '' : '');
  const [notes, setNotes] = useState(contact ? contact.notes || '' : '');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);

  // Opening the panel should put the cursor in it; otherwise the agent has
  // clicked Edit and still has to find the first field.
  useEffect(() => {
    if (nameRef.current) nameRef.current.focus();
  }, []);

  const country = countryFor(iso, countryCode);
  const resolved = dialTarget(number, country.dial);
  const hasDigits = String(number).replace(/[^0-9]/g, '') !== '';

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      await onSave({ name, number: resolved, company, notes });
      // success unmounts this panel
    } catch (err) {
      /* The server returns every problem it found, not just the first, so a
         form with two mistakes is fixed in one pass. `details` is that list;
         the message alone is the first of them. */
      setErrors(err.details && err.details.length ? err.details : [err.message || 'Could not save.']);
      setBusy(false);
    }
  }

  /* Esc still cancels, as it did when this was a dialog — it is the habit the
     control teaches. It is scoped to the panel rather than the document: this
     is not modal, and a global Esc would also fire while the agent is working
     in the table. */
  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <section className="panel contact-panel" aria-label={editing ? 'Edit contact' : 'Add contact'}>
      <div className="panel-head">
        <h2>{editing ? 'Edit contact' : 'Add contact'}</h2>
        <button type="button" className="modal-x" onClick={onClose} aria-label="Close">
          &times;
        </button>
      </div>

      <form className="panel-form" onSubmit={submit} onKeyDown={onKeyDown}>
        <label className="field-label" htmlFor="contactName">
          Name
        </label>
        <input
          className="text-field"
          id="contactName"
          ref={nameRef}
          type="text"
          maxLength={80}
          autoComplete="off"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />

        <label className="field-label" htmlFor="contactCompany">
          Firm <span className="field-optional">optional</span>
        </label>
        <input
          className="text-field"
          id="contactCompany"
          type="text"
          maxLength={80}
          autoComplete="off"
          value={company}
          onChange={(event) => setCompany(event.target.value)}
        />

        <label className="field-label" htmlFor="contactNumber">
          Phone number
        </label>
        <NumberField
          id="contactNumber"
          value={number}
          onChange={setNumber}
          country={country}
          onCountry={setIso}
          labelBase="Contact number"
        />
        {hasDigits ? (
          <p className="field-note muted">
            Saved as <strong className="dial-preview">{fmtNumberSpaced(resolved, country.dial)}</strong>.
          </p>
        ) : null}

        <label className="field-label" htmlFor="contactNotes">
          Note <span className="field-optional">optional</span>
        </label>
        <textarea
          className="text-field text-area"
          id="contactNotes"
          rows={3}
          maxLength={500}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />

        {errors.length ? (
          <div className="form-errors" role="alert">
            {errors.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </div>
        ) : null}

        <div className="panel-form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="btn-plain" onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>

        {/* The reference says "past calls keep the earlier name". This build
            cannot promise that: the call store holds numbers, and the name
            beside a call is looked up live. Saying so is more use than
            repeating a guarantee the data model does not make. */}
        <p className="field-note muted">
          The history stores numbers, not names — renaming a contact also changes the name shown
          beside their past calls.
        </p>
      </form>
    </section>
  );
}
