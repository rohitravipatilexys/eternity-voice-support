import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.ts';
import { matchKey } from '../../../shared/phone-number.ts';

/**
 * The phone book, loaded once for the whole signed-in app.
 *
 * It sits above the router for the same reason the Plivo registration does:
 * the calls table, the incoming banner and the dial pad all want to put a name
 * to a number, and reloading the list on every navigation would mean a call
 * arriving mid-navigation showed a bare number for a contact that is already
 * saved.
 *
 * Unlike the call list this is not polled. A phone book changes when someone
 * edits it, and the editor is in this tab — so every write refreshes the list
 * itself. The cost of being a few minutes stale against another agent's edit
 * is a missing name, which the next reload fixes.
 */
const ContactsContext = createContext(null);

/**
 * What a component gets when no provider is above it.
 *
 * The calls table renders on pages that always have one, but a lookup that
 * throws would turn "the phone book failed to load" into a blank screen where
 * the call history should be. Returning no match is the honest degradation:
 * numbers show as numbers.
 */
const NO_CONTACTS = {
  contacts: [],
  loading: false,
  error: '',
  lookup: () => null,
  reload: async () => {},
  create: async () => {
    throw new Error('The contact store is not available.');
  },
  update: async () => {
    throw new Error('The contact store is not available.');
  },
  remove: async () => {
    throw new Error('The contact store is not available.');
  },
};

export function ContactsProvider({ onUnauthorised, children }) {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Held in a ref so a new callback identity on the parent cannot restart the
  // initial load.
  const unauthorisedRef = useRef(onUnauthorised);
  unauthorisedRef.current = onUnauthorised;

  const reload = useCallback(async () => {
    try {
      const body = await api.listContacts();
      setContacts(body.contacts || []);
      setError('');
    } catch (err) {
      if (err.status === 401 && unauthorisedRef.current) unauthorisedRef.current();
      else setError(err.message || 'Could not load the phone book.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  /**
   * Number -> contact, keyed the way the server checks for duplicates.
   *
   * Built once per change rather than scanned per row: the calls table asks
   * twice for every row it draws, and at 25 rows a linear scan would be 50
   * passes over the book on each of the two-second polls.
   */
  const index = useMemo(() => {
    const map = new Map();
    for (const contact of contacts) {
      const key = matchKey(contact.number);
      if (key) map.set(key, contact);
    }
    return map;
  }, [contacts]);

  const lookup = useCallback(
    (value) => {
      const key = matchKey(value);
      return key ? index.get(key) || null : null;
    },
    [index],
  );

  /* Each write re-reads the list rather than patching it locally. The server
     normalises the number and stamps updatedAt, so what it stored is not quite
     what was sent — and a list that is sorted by name has to be re-sorted
     after a rename anyway. */
  const create = useCallback(
    async (fields) => {
      const body = await api.createContact(fields);
      await reload();
      return body.contact;
    },
    [reload],
  );

  const update = useCallback(
    async (id, fields) => {
      const body = await api.updateContact(id, fields);
      await reload();
      return body.contact;
    },
    [reload],
  );

  const remove = useCallback(
    async (id) => {
      await api.deleteContact(id);
      await reload();
    },
    [reload],
  );

  const value = useMemo(
    () => ({ contacts, loading, error, lookup, reload, create, update, remove }),
    [contacts, loading, error, lookup, reload, create, update, remove],
  );

  return <ContactsContext.Provider value={value}>{children}</ContactsContext.Provider>;
}

export function useContactsContext() {
  return useContext(ContactsContext) || NO_CONTACTS;
}
