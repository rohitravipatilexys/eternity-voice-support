/**
 * The phone book.
 *
 * Its own file and its own write queue, deliberately apart from the call
 * store. The two have nothing in common but their format: calls are written by
 * webhook traffic several times during a single conversation and are capped and
 * rolled over, contacts are edited by hand a few times a week and must never be
 * dropped to make room. Sharing one file would queue every contact edit behind
 * call traffic and let one bad write take both down.
 */
import crypto from 'node:crypto';
import { matchKey, toE164 } from '../shared/phone-number.ts';
import { config } from './config.ts';
import type { Contact } from '../shared/contracts.ts';
import { jsonFile } from './json-file.ts';

const store = jsonFile<Contact>(() => config.contactsFile);

const LIMITS = { name: 80, company: 80, notes: 500 };

/* --------------------------------------------------------- the number */

/** Normalize contact input, including requests that bypass the browser picker. */
export function normaliseNumber(value: unknown, countryCode = config.countryCode) {
  return toE164(value, countryCode);
}

/* ---------------------------------------------------------- validation */

function clean(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * Check one contact against the others.
 *
 * Returns every problem rather than the first, so a form with two mistakes in
 * it does not have to be submitted twice to learn about both.
 */
export function validateContact(input, { existing = [], id = null }: { existing?: Contact[]; id?: string | null } = {}) {
  const name = clean(input && input.name);
  const number = normaliseNumber(input && input.number);
  const company = clean(input && input.company);
  // Notes keep their line breaks; only the ends are trimmed.
  const notes = String((input && input.notes) ?? '').trim();

  const errors = [];

  if (name === '') errors.push('A name is required.');
  else if (name.length > LIMITS.name) {
    errors.push(`The name must be ${LIMITS.name} characters or fewer.`);
  }

  const digits = number.replace(/[^0-9]/g, '');
  if (number === '') errors.push('A number is required.');
  else if (digits.length < 6) errors.push('That number is too short to dial.');
  else if (digits.length > 15) errors.push('That number is longer than E.164 allows.');

  if (company.length > LIMITS.company) {
    errors.push(`The company must be ${LIMITS.company} characters or fewer.`);
  }
  if (notes.length > LIMITS.notes) {
    errors.push(`The note must be ${LIMITS.notes} characters or fewer.`);
  }

  if (number !== '') {
    const key = matchKey(number);
    const clash = existing.find((c) => c.id !== id && matchKey(c.number) === key);
    if (clash) errors.push(`${clash.name} already has that number.`);
  }

  return { errors, value: { name, number, company, notes } };
}

/* -------------------------------------------------------------- reads */

/** Alphabetical by name, which is the only order a phone book is read in. */
export async function listContacts() {
  const all = await store.read();
  return Object.values(all).sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }),
  );
}

export async function getContact(id) {
  if (!id) return null;
  const all = await store.read();
  return all[id] || null;
}

export async function countContacts() {
  return Object.keys(await store.read()).length;
}

/* ------------------------------------------------------------- writes */

function now() {
  return new Date().toISOString();
}

/**
 * Add one.
 *
 * Validation happens inside the mutation, not before it, so the duplicate check
 * reads the same snapshot the write lands on. Checking first and writing second
 * leaves a window where two requests both see no clash and both insert.
 */
export async function createContact(input) {
  let outcome = { errors: ['Could not save the contact.'], contact: null };

  await store.mutate((all) => {
    const existing = Object.values(all);
    const { errors, value } = validateContact(input, { existing });
    if (errors.length) {
      outcome = { errors, contact: null };
      return all;
    }

    const id = crypto.randomUUID();
    const stamp = now();
    const contact = { id, ...value, createdAt: stamp, updatedAt: stamp };
    all[id] = contact;
    outcome = { errors: [], contact };
    return all;
  });

  return outcome;
}

/** Change one. `missing` tells the route to answer 404 rather than 400. */
export async function updateContact(id, input) {
  let outcome = { errors: ['Could not save the contact.'], contact: null, missing: false };

  await store.mutate((all) => {
    const current = all[id];
    if (!current) {
      outcome = { errors: ['No such contact.'], contact: null, missing: true };
      return all;
    }

    const existing = Object.values(all);
    const { errors, value } = validateContact(input, { existing, id });
    if (errors.length) {
      outcome = { errors, contact: null, missing: false };
      return all;
    }

    const contact = { ...current, ...value, updatedAt: now() };
    all[id] = contact;
    outcome = { errors: [], contact, missing: false };
    return all;
  });

  return outcome;
}

/** Resolves false when there was nothing to delete, so the route can 404. */
export async function deleteContact(id) {
  let removed = false;
  await store.mutate((all) => {
    if (!all[id]) return all;
    delete all[id];
    removed = true;
    return all;
  });
  return removed;
}
