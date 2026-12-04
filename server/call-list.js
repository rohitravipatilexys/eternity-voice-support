/**
 * Turning stored calls into the rows a CSV wants.
 *
 * The browser does this with the helpers in client/src/lib/format.js. The
 * server cannot import those — they are bundled client code — so the few
 * pure functions it needs are here, and they are deliberately short enough to
 * read against their counterparts. The column list and the escaping ARE
 * shared, in shared/call-csv.js, because those are the parts where a quiet
 * disagreement would actually hurt.
 */
import { config } from './config.js';
import { listContacts } from './contacts.js';
import { matchKey } from './contacts.js';
import { CALL_COLUMNS, callRow, toCsv } from '../shared/call-csv.js';
import { recordingExtension } from './recordings.js';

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

export function isOutbound(call) {
  return String(call.direction || 'inbound').toLowerCase().startsWith('out');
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
    return (new Date(call.endedAt) - new Date(call.answeredAt)) / 1000;
  }
  return null;
}

export function fmtDuration(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Plivo's dial status first; whether it was answered second. */
export function outcomeOf(call) {
  const status = String(call.status || '').toLowerCase();
  const out = isOutbound(call);

  if (status === 'ringing') return 'Ringing';
  if (status === 'in-progress') return 'In progress';
  if (status === 'rejected') return 'Rejected';
  if (status === 'completed' || call.answeredAt) return 'Answered';
  if (status === 'busy') return out ? 'Attempted: busy' : 'Missed (busy)';
  if (status === 'no-answer') return out ? 'Attempted: no answer' : 'Missed';
  if (status === 'cancel' || status === 'cancelled') return 'Attempted: cancelled';
  if (status === 'failed') return 'Attempted: failed';
  return out ? 'Attempted: failed' : 'Missed';
}

const RECORDING_OVERDUE_MS = 24 * 60 * 60 * 1000;

export function recordingStateOf(call, now = Date.now()) {
  if (call.recordingUrl) return 'Saved';
  if (!call.answeredAt) return 'No audio';
  if (!call.endedAt) return 'In call';
  const ended = new Date(call.endedAt).getTime();
  if (Number.isFinite(ended) && now - ended > RECORDING_OVERDUE_MS) return 'Pending, overdue';
  return 'Pending';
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
