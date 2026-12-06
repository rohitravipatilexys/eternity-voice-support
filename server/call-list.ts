/** Format stored calls for CSV exports and name their recording files. */
import { isOutbound, outcomeOf, recordingStateOf } from '../shared/call-state.ts';
import { config } from './config.ts';
import { listContacts, matchKey } from './contacts.ts';
import { CALL_COLUMNS, callRow, toCsv } from '../shared/call-csv.ts';
import { recordingExtension } from './recordings.ts';

/** "26 Nov, 14:51:09", always Indian Standard Time — the column says so. */
export function fmtIst(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const zone = { timeZone: 'Asia/Kolkata' };
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', ...zone });
  const time = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    ...zone,
  });
  return `${date}, ${time}`;
}

/** On an inbound call the console is the "to", so the person is the "from". */
export function otherParty(call) {
  return isOutbound(call) ? call.to : call.from;
}

function toE164(value) {
  const raw = String(value ?? '').trim();
  if (raw === '') return '';
  if (raw.startsWith('+')) return `+${raw.slice(1).replace(/[^0-9]/g, '')}`;

  const digits = raw.replace(/[^0-9]/g, '');
  if (digits === '') return '';
  const cc = String(config.countryCode || '').replace(/[^0-9]/g, '');
  if (cc === '') return `+${digits}`;
  if (digits.startsWith(cc) && digits.length > cc.length) return `+${digits}`;
  return `+${cc}${digits.replace(/^0+/, '')}`;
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
    return /^\+?[0-9]+$/.test(user) ? toE164(user) : 'Browser endpoint';
  }

  if (/^\+?[0-9][0-9\s()-]*$/.test(s)) return toE164(s);
  return s;
}

export function callDuration(call) {
  if (typeof call.durationSec === 'number') return call.durationSec;
  if (call.answeredAt && call.endedAt) {
    return (new Date(call.endedAt).getTime() - new Date(call.answeredAt).getTime()) / 1000;
  }
  return null;
}

export function fmtDuration(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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
