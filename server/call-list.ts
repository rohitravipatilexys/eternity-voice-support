/** Format stored calls for CSV exports and name their recording files. */
import { formatDuration, formatIst } from '../shared/call-format.ts';
import { isOutbound, otherParty, outcomeOf, recordingStateOf } from '../shared/call-state.ts';
import { config } from './config.ts';
import { matchKey, toE164 } from '../shared/phone-number.ts';
import { listContacts } from './contacts.ts';
import { CALL_COLUMNS, callRow, toCsv } from '../shared/call-csv.ts';
import { recordingExtension } from './recordings.ts';

/** IST clock for a cell. Empty when the instant is missing; the screen shows an em dash. */
export function fmtIst(iso) {
  return formatIst(iso) ?? '';
}

/** The user part of a SIP URI is the caller's number; the rest is a label. */
export function fmtNumber(value) {
  if (!value) return '';
  const s = String(value).trim();
  if (/^(test|echo)$/i.test(s)) return s.toLowerCase();

  const stripped = s.replace(/^sips?:/i, '');
  if (stripped.includes('@')) {
    const user = stripped.split('@')[0].trim();
    if (user === '') return '';
    return /^\+?[0-9]+$/.test(user) ? toE164(user, config.countryCode) : 'Browser endpoint';
  }

  if (/^\+?[0-9][0-9\s()-]*$/.test(s)) return toE164(s, config.countryCode);
  return s;
}

/**
 * Seconds for an export.
 *
 * Blank unless the call has both an answer and an end. A live call's clock
 * belongs on screen, not in a file.
 */
export function callDuration(call) {
  if (typeof call.durationSec === 'number') return call.durationSec;
  if (call.answeredAt && call.endedAt) {
    return (new Date(call.endedAt).getTime() - new Date(call.answeredAt).getTime()) / 1000;
  }
  return null;
}

/** mm:ss, or an empty cell when there is no duration. */
export function fmtDuration(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '';
  return formatDuration(seconds);
}

/** The name a recording is given inside an archive. */
export function recordingFileName(call) {
  if (!call.recordingUrl) return '';
  const stamp = String(call.startedAt || '').slice(0, 19).replace(/[:T]/g, '-');
  const safeId = String(call.uuid).replace(/[^A-Za-z0-9_-]/g, '');
  return `recordings/${stamp}_${safeId}.${recordingExtension()}`;
}

/**
 * The call list as a CSV document.
 *
 * `hashes` maps a call id to the SHA-256 of the recording that went into the
 * archive beside it. Absent for a list downloaded on its own, where nothing
 * has been read and there is nothing honest to put in the column.
 */
export async function callsToCsv(calls, hashes = null) {
  const contacts = await listContacts();
  const byNumber = new Map();
  for (const contact of contacts) {
    const key = matchKey(contact.number);
    if (key) byNumber.set(key, contact);
  }

  const rows = [CALL_COLUMNS];
  for (const call of calls) {
    const party = otherParty(call);
    const contact = byNumber.get(matchKey(party)) || null;
    rows.push(
      callRow({
        id: call.uuid,
        at: fmtIst(call.startedAt),
        direction: isOutbound(call) ? 'Outgoing' : 'Incoming',
        contact: contact ? contact.name : '',
        number: fmtNumber(party),
        outcome: outcomeOf(call),
        duration: fmtDuration(callDuration(call)),
        recording: recordingStateOf(call),
        file: recordingFileName(call),
        sha256: hashes ? hashes.get(call.uuid) || '' : '',
      }),
    );
  }

  return toCsv(rows);
}
