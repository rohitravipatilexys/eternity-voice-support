/** Display helpers, ported from the PHP build's app.js / calls.js. */

import { COUNTRIES } from './countries.js';

/**
 * The user part of a SIP URI, or null when this is not one.
 *
 * "sip:918096424449@phone.plivo.com" -> "918096424449"
 */
function sipUser(value) {
  const s = String(value ?? '').trim().replace(/^sips?:/i, '');
  if (!s.includes('@')) return null;
  const user = s.split('@')[0].trim();
  return user === '' ? null : user;
}

/**
 * Promote whatever was typed or reported to E.164.
 *
 * Deliberately the same rule as normaliseSipTarget on the server, so what the
 * console shows is what Plivo will actually be asked to dial. A bare national
 * number gains the configured country code; anything already carrying one is
 * left as it is.
 *
 * Note the ambiguity this inherits: with countryCode "+91", a ten-digit mobile
 * that happens to begin 91 reads as already-prefixed. That is the server's
 * behaviour too, and the two must not disagree.
 */
export function toE164(value, countryCode = '') {
  const raw = String(value ?? '').trim();
  if (raw === '') return '';

  if (raw.startsWith('+')) return `+${raw.slice(1).replace(/[^0-9]/g, '')}`;

  const digits = raw.replace(/[^0-9]/g, '');
  if (digits === '') return '';

  const cc = String(countryCode || '').replace(/[^0-9]/g, '');
  if (cc === '') return `+${digits}`;
  if (digits.startsWith(cc) && digits.length > cc.length) return `+${digits}`;
  return `+${cc}${digits.replace(/^0+/, '')}`;
}

/**
 * What the dial pad actually hands to Plivo.
 *
 * Unlike toE164 above — which formats numbers that have already happened and
 * so has to guess — this resolves a number the agent is typing next to a
 * country picker, where there is nothing to guess: the field means the
 * national number for the country on show, so the code is always prepended.
 *
 * That is why the guessing rule is not reused here. It could not tell
 * 9188887777 (a real Indian mobile — they may start 91) from a pasted
 * 919876543210, and dialled the first as though it were already
 * international. An agent who wants to give a full international number types
 * the "+", which passes through untouched.
 *
 * Keywords, SIP addresses and endpoint usernames are not numbers; they go out
 * exactly as typed.
 */
export function dialTarget(typed, dial) {
  const t = String(typed ?? '').trim();
  if (t === '') return t;
  if (/^(test|echo)$/i.test(t)) return t;
  if (t.includes('@') || t.startsWith('+')) return t;
  if (!/^[0-9\s()-]+$/.test(t)) return t;

  const cc = String(dial || '').replace(/[^0-9]/g, '');
  // A trunk prefix belongs to national dialling and never to E.164.
  const national = t.replace(/[^0-9]/g, '').replace(/^0+/, '');
  return `+${cc}${national}`;
}

/**
 * A call participant, as E.164.
 *
 * The SIP branch is the subtle one. Both ends of a call can arrive as a SIP
 * URI, and the user part says which is which:
 *
 *   sip:918096424449@phone.plivo.com        an inbound caller's number
 *   sip:eternitysupport1939…@phone.plivo.com  this console's own endpoint
 *
 * Collapsing every SIP URI to "Browser endpoint" was wrong for the first case:
 * the incoming-call banner showed "Browser endpoint" instead of who was
 * calling. Only a non-numeric user part is the endpoint.
 *
 * The self-test keywords are not numbers, so leave them alone.
 */
export function fmtNumber(value, countryCode = '') {
  if (!value) return 'Unknown';
  const s = String(value).trim();
  if (/^(test|echo)$/i.test(s)) return s.toLowerCase();

  const user = sipUser(s);
  if (user !== null) {
    return /^\+?[0-9]+$/.test(user) ? toE164(user, countryCode) : 'Browser endpoint';
  }

  // Digits, with the usual punctuation people type. Anything else — "unknown",
  // "dashboard" — is a label, and prefixing it with "+" only made it look like
  // a broken number.
  if (/^\+?[0-9][0-9\s()-]*$/.test(s)) return toE164(s, countryCode);
  return s;
}

/**
 * The longest calling code the master recognises at the start of these digits.
 *
 * Longest wins because the codes nest: "1" is the United States and "1868" is
 * Trinidad and Tobago, so a shortest-match would swallow every NANP territory
 * into +1 and mis-split the rest of the number.
 */
function longestDialPrefix(digits) {
  let best = '';
  for (const country of COUNTRIES) {
    const code = country.dial.slice(1);
    if (digits.startsWith(code) && code.length > best.length && digits.length > code.length) {
      best = code;
    }
  }
  return best || null;
}

/** Two-digit STD codes for the Indian metros, which group as 80 3179 2130. */
const METRO_STD = ['11', '20', '22', '33', '40', '44', '79', '80'];

/**
 * The same number set airy, for the places it is the hero rather than a table
 * cell — the header and the call bands.
 *
 * `preferLandline` decides how an Indian ten-digit number is grouped, because
 * the number alone cannot say: 80xxxxxxxx is either a Bengaluru landline or a
 * mobile in the 80 series. Pass it for the support DID, which is far more
 * likely to be a metro landline ("+91 80 3179 2130"). Leave it off for whoever
 * is on the call — an inbound caller is overwhelmingly a mobile, and the metro
 * grouping made a caller's mobile read as a landline ("+91 80 9642 4449"
 * instead of "+91 80964 24449").
 *
 * A wrong guess is only ever cosmetic; nothing dials from this.
 */
export function fmtNumberSpaced(value, countryCode = '', options = {}) {
  const { preferLandline = false } = options;

  const raw = String(value ?? '').trim();
  if (raw === '') return 'not configured';

  const e164 = fmtNumber(raw, countryCode);
  // "Browser endpoint", "test", "Unknown" — nothing to group.
  if (!e164.startsWith('+')) return e164;

  const digits = e164.slice(1);

  if (digits.length === 12 && digits.startsWith('91')) {
    const national = digits.slice(2);
    const landline = preferLandline && METRO_STD.includes(national.slice(0, 2));
    const grouped = landline
      ? `${national.slice(0, 2)} ${national.slice(2, 6)} ${national.slice(6)}`
      : `${national.slice(0, 5)} ${national.slice(5)}`;
    return `+91 ${grouped}`;
  }

  // North America, where the country code is a single digit and splitting it
  // off matters: without this "+14155550123" grouped as "+141 5555 0123",
  // which reads as country code 141.
  if (digits.length === 11 && digits.startsWith('1')) {
    const n = digits.slice(1);
    return `+1 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
  }

  /* Everywhere else, split the calling code off using the country master and
     leave the national number whole.

     Deliberately no grouping beyond that. Each country has its own convention
     and inventing one produced worse output than none: "+971501234567" came
     out as "+9715 0123 4567", which splits the calling code down the middle.
     Separating "+971" from "501234567" is something the master actually knows,
     so that is as far as this goes. */
  const dial = longestDialPrefix(digits);
  if (dial) return `+${dial} ${digits.slice(dial.length)}`;

  const chunks = [];
  for (let end = digits.length; end > 0; end -= 4) {
    chunks.unshift(digits.slice(Math.max(0, end - 4), end));
  }
  return `+${chunks.join(' ')}`;
}

export function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return (
    `${d.toLocaleDateString([], { day: '2-digit', month: 'short' })} ` +
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
}

export function fmtDuration(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Prefer what the server recorded; fall back to counting from answeredAt. */
export function callDuration(call) {
  if (typeof call.durationSec === 'number') return call.durationSec;
  if (call.answeredAt) {
    const end = call.endedAt ? new Date(call.endedAt) : new Date();
    return (end - new Date(call.answeredAt)) / 1000;
  }
  return null;
}

/** "missed" is everything that is not live and was never answered. */
export function bucketOf(call) {
  if (call.status === 'ringing') return 'ringing';
  if (call.status === 'in-progress') return 'in-progress';
  if (call.status === 'completed') return 'completed';
  return 'missed';
}

export function matchesFilter(call, filter) {
  if (filter === 'all') return true;
  if (filter === 'recorded') return Boolean(call.recordingUrl);
  return bucketOf(call) === filter;
}

/** Digits only, so "+91 98765 43210" and "9876543210" compare equal. */
function digitsOf(value) {
  return String(value ?? '').replace(/[^0-9]/g, '');
}

/**
 * Does this call match what was typed?
 *
 * Two modes, because the two things people search for behave differently:
 *
 *  - A query that is basically a number is compared digit-to-digit against
 *    both ends of the call. Without this, searching "98765" would miss
 *    "+91 98765 43210" because of the spaces and the plus.
 *  - Anything else is a plain substring match over the number, the status, the
 *    bucket (so "missed" works even though it is derived, not stored) and the
 *    hangup cause.
 */
export function matchesQuery(call, query, lookup = null) {
  const q = String(query ?? '').trim().toLowerCase();
  if (q === '') return true;

  /* The contact behind this call, when the caller passed a way to find one.
     The call store holds numbers and nothing else, so without this the only
     thing on screen that could not be searched for was the thing the row
     actually shows — a name. */
  const contact = lookup ? lookup(otherParty(call)) : null;

  const queryDigits = digitsOf(q);
  const looksNumeric = queryDigits.length >= 2 && /^[\d\s+()-]+$/.test(q);
  if (looksNumeric) {
    return (
      digitsOf(call.from).includes(queryDigits) ||
      digitsOf(call.to).includes(queryDigits) ||
      (contact ? digitsOf(contact.number).includes(queryDigits) : false)
    );
  }

  /* Everything a reader can see on the row, plus the two fields behind the
     name. outcomeOf's label is in here because that is the word in the
     column — searching "missed" should find the rows marked Missed, not
     whatever the store happened to call their status. */
  const haystack = [
    contact && contact.name,
    contact && contact.company,
    call.from,
    call.to,
    call.status,
    bucketOf(call),
    outcomeOf(call).label,
    call.hangupCause,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

export function countBuckets(calls) {
  const counts = {
    all: calls.length,
    ringing: 0,
    'in-progress': 0,
    completed: 0,
    missed: 0,
    recorded: 0,
  };
  for (const c of calls) {
    counts[bucketOf(c)] += 1;
    if (c.recordingUrl) counts.recorded += 1;
  }
  return counts;
}

/* ------------------------------------------------------------ contacts */

/**
 * The key two numbers are considered "the same" by.
 *
 * An identical copy of matchKey in server/contacts.js — the server rejects
 * duplicates with it, this matches callers with it, and they must agree or a
 * number the server calls a duplicate would show no name here.
 *
 * The last ten digits, because one person reaches the console written several
 * ways: +919876543210 from the carrier, 09876543210 typed by an agent,
 * 9876543210 pasted from a spreadsheet. Matching whole E.164 strings would
 * file those as three people and name only one of them. It can collide in
 * principle, across countries; the cost is a wrong name beside a call, never a
 * wrong number dialled. Nothing dials from this.
 */
export function matchKey(value) {
  const digits = String(value ?? '').replace(/[^0-9]/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Take an E.164 number back apart into its calling code and the rest.
 *
 * The contact form needs this: a number is stored whole, but the field in
 * front of the agent means "the national number for the country on show".
 * Without the split, editing +919876543210 would ask them to retype a country
 * code they never typed.
 *
 * Falls back to the number whole when no code is recognised, which leaves the
 * picker out of it rather than guessing a country.
 */
export function splitE164(value) {
  const e164 = fmtNumber(value, '');
  if (!e164.startsWith('+')) return { dial: '', national: String(value ?? '') };

  const digits = e164.slice(1);
  const code = longestDialPrefix(digits);
  if (!code) return { dial: '', national: e164 };
  return { dial: `+${code}`, national: digits.slice(code.length) };
}

/**
 * Does this contact match what was typed?
 *
 * Numbers compare digit-to-digit for the same reason calls do — "98765" has to
 * find "+91 98765 43210" — and everything else is a plain substring over the
 * fields someone would search by.
 */
export function matchesContact(contact, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (q === '') return true;

  const queryDigits = digitsOf(q);
  if (queryDigits.length >= 2 && /^[\d\s+()-]+$/.test(q)) {
    return digitsOf(contact.number).includes(queryDigits);
  }

  const haystack = [contact.name, contact.company, contact.notes]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

/* ------------------------------------------------- the reference's list */

/**
 * "26 Nov, 14:51:09", always in Indian Standard Time.
 *
 * The column is headed "(IST)", so it has to BE IST — the browser's own
 * timezone would make that label a lie for anyone reading the console from
 * outside India, which is exactly the person who would be misled by it. The
 * line and the business are Indian; the clock follows them, not the laptop.
 */
export function fmtIst(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';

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

/** The same instant without the seconds, for the player's label. */
export function fmtIstShort(iso) {
  const full = fmtIst(iso);
  return full === '—' ? full : full.replace(/:\d{2}$/, '');
}

/** True when this call went out from the console rather than coming in. */
export function isOutbound(call) {
  return String(call.direction || 'inbound').toLowerCase().startsWith('out');
}

/**
 * The other party.
 *
 * On an inbound call the console is the "to", so the person is the "from";
 * outbound it is the other way round. One Contact column is more use than the
 * two From/To columns it replaces — on every row, one of those two was this
 * console, and reading "Browser endpoint" twenty times a day tells nobody
 * anything.
 */
export function otherParty(call) {
  return isOutbound(call) ? call.to : call.from;
}

/**
 * What happened, as the reference words it.
 *
 * `status` carries Plivo's own dial status for an outbound call — completed,
 * no-answer, busy, failed, cancel — so the outcome is read from that first
 * and only falls back to whether the call was ever answered.
 *
 * The same status means different things in each direction: a call nobody
 * picked up is "Missed" when it was coming to us and "Attempted: no answer"
 * when we were the ones ringing. Collapsing the two would hide the only
 * figure a support desk is judged on.
 */
export function outcomeOf(call) {
  const status = String(call.status || '').toLowerCase();
  const out = isOutbound(call);

  if (status === 'ringing') return { label: 'Ringing', tone: 'warn' };
  if (status === 'in-progress') return { label: 'In progress', tone: 'info' };
  if (status === 'rejected') return { label: 'Rejected', tone: 'warn' };
  if (status === 'completed' || call.answeredAt) return { label: 'Answered', tone: 'ok' };

  if (status === 'busy') return out ? { label: 'Attempted: busy', tone: 'warn' } : { label: 'Missed (busy)', tone: 'bad' };
  if (status === 'no-answer') return out ? { label: 'Attempted: no answer', tone: 'warn' } : { label: 'Missed', tone: 'bad' };
  if (status === 'cancel' || status === 'cancelled') return { label: 'Attempted: cancelled', tone: 'warn' };
  if (status === 'failed') return { label: 'Attempted: failed', tone: 'bad' };

  return out ? { label: 'Attempted: failed', tone: 'bad' } : { label: 'Missed', tone: 'bad' };
}

/** A recording is overdue once Plivo has had a day to hand it over. */
const RECORDING_OVERDUE_MS = 24 * 60 * 60 * 1000;

/**
 * Where the recording has got to.
 *
 * "Pending, overdue" is the one that earns its place. A recording arrives a
 * few seconds after the call, so one that is still missing a day later is not
 * slow — something went wrong, usually a callback that never reached this
 * server. The old column said "processing…" forever, which was a lie that got
 * more wrong with every hour.
 */
export function recordingStateOf(call, now = Date.now()) {
  if (call.recordingUrl) return { label: 'Saved', tone: 'ok' };
  if (!call.answeredAt) return { label: 'No audio', tone: 'grey' };
  if (!call.endedAt) return { label: 'In call', tone: 'grey' };

  const ended = new Date(call.endedAt).getTime();
  if (Number.isFinite(ended) && now - ended > RECORDING_OVERDUE_MS) {
    return { label: 'Pending, overdue', tone: 'warn' };
  }
  return { label: 'Pending', tone: 'warn' };
}
