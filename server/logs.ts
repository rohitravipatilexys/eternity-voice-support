/**
 * The two audit trails the admin screens read: who signed in, and who changed
 * the phone book.
 *
 * Append-only from the application's side — nothing here updates or deletes an
 * entry, only adds one and drops the oldest when the file gets long. That is
 * the whole point of an audit trail: the dealer can edit a contact, and the
 * record that they did so is not something the app offers to tidy away.
 *
 * Both are capped rather than unbounded. A JSON file read and rewritten on
 * every append is fine for a few hundred rows and a bad idea for a few
 * hundred thousand; if these ever need to be kept for years they belong in
 * SQLite, and the shape here is deliberately easy to move.
 */
import crypto from 'node:crypto';
import { config } from './config.ts';
import type { AuditEntry, LoginEntry, ContactEntry } from '../shared/contracts.ts';
import { jsonFile } from './json-file.ts';

const MAX_ENTRIES = 500;

const loginStore = jsonFile<LoginEntry>(() => config.loginLogFile);
const contactStore = jsonFile<ContactEntry>(() => config.contactLogFile);

function now() {
  return new Date().toISOString();
}

/** Newest first, trimmed to the cap. */
function sorted<T extends AuditEntry>(all: Record<string, T>, limit: number) {
  return Object.values(all)
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
    .slice(0, limit);
}

function append<T extends AuditEntry>(store: ReturnType<typeof jsonFile<T>>, entry: Omit<T, 'id' | 'at'>) {
  return store.mutate((all) => {
    const id = crypto.randomUUID();
    all[id] = { id, at: now(), ...entry } as T;

    const keys = Object.keys(all);
    if (keys.length <= MAX_ENTRIES) return all;

    const newest = sorted(all, MAX_ENTRIES);
    const trimmed: Record<string, T> = {};
    for (const row of newest) trimmed[row.id] = row;
    return trimmed;
  });
}

/* ------------------------------------------------------------ device */

/**
 * "Chrome, Windows" out of a user-agent string.
 *
 * Deliberately crude. The column exists so an admin can tell one of their own
 * sessions from somebody else's, and "Chrome, Windows" does that; parsing a
 * user-agent properly is a library's job and the extra precision would not
 * change a single decision made from this screen.
 *
 * Order matters: Edge and Opera both claim to be Chrome, and Chrome claims to
 * be Safari, so the most specific name has to be tested first.
 */
export function describeDevice(userAgent) {
  const ua = String(userAgent || '');
  if (ua === '') return 'Unknown';

  const browser =
    /\bEdg\//.test(ua) ? 'Edge'
    : /\bOPR\/|\bOpera\b/.test(ua) ? 'Opera'
    : /\bChrome\//.test(ua) ? 'Chrome'
    : /\bFirefox\//.test(ua) ? 'Firefox'
    : /\bSafari\//.test(ua) ? 'Safari'
    : 'Unknown browser';

  const platform =
    /Windows/.test(ua) ? 'Windows'
    : /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : 'Unknown platform';

  return `${browser}, ${platform}`;
}

/**
 * The address the request came from.
 *
 * Express is configured with trust proxy, so req.ip is already the client's
 * address rather than the tunnel's. The ::ffff: prefix is how Node reports an
 * IPv4 address on a dual-stack socket and means nothing to a reader.
 */
export function clientIp(req) {
  const ip = String((req && req.ip) || '').replace(/^::ffff:/, '');
  return ip === '::1' ? '127.0.0.1' : ip || 'unknown';
}

/* ------------------------------------------------------- login trail */

/**
 * One line per sign-in, sign-out or refused attempt.
 *
 * Refused attempts are in here on purpose. A list of successful logins tells
 * an admin who was working; a list that also shows six failures at 03:00 from
 * an address nobody recognises tells them something they need to act on.
 */
export function logLogin({ user, role, event, req }) {
  return append(loginStore, {
    user: String(user || 'unknown'),
    role: String(role || ''),
    event: String(event || ''),
    device: describeDevice(req && req.get && req.get('user-agent')),
    ip: clientIp(req),
  }).catch((error) => {
    console.error('[log] could not record sign-in event:', error.message);
  });
}

export async function listLogins(limit = MAX_ENTRIES) {
  return sorted(await loginStore.read(), limit);
}

/** Wait until a sign-in audit write already in flight has hit disk. */
export function whenLoginLogIdle() {
  return loginStore.idle();
}

/* ---------------------------------------------------- phone book trail */

/** One line per contact added, changed or removed, and by whom. */
export function logContactChange({ user, action, contact, detail }) {
  return append(contactStore, {
    user: String(user || 'unknown'),
    action: String(action || ''),
    contactId: contact ? String(contact.id || '') : '',
    name: contact ? String(contact.name || '') : '',
    detail: String(detail || ''),
  }).catch((error) => {
    console.error('[log] could not record contact change:', error.message);
  });
}

export async function listContactChanges(limit = MAX_ENTRIES) {
  return sorted(await contactStore.read(), limit);
}

/**
 * What changed between two versions of a contact, in words.
 *
 * Field by field rather than "edited", because "Asha Rao: number changed" is
 * the line that makes the history worth reading — it is the difference
 * between an audit trail and a list of timestamps.
 */
export function describeEdit(before, after) {
  const fields = [
    ['name', 'name'],
    ['number', 'number'],
    ['company', 'firm'],
    ['notes', 'note'],
  ];

  const changed = fields
    .filter(([key]) => String(before[key] || '') !== String(after[key] || ''))
    .map(([, label]) => label);

  if (changed.length === 0) return 'saved with no change';
  return `${changed.join(' and ')} changed`;
}
