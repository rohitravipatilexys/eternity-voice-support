import { otherParty, outcomeOf } from '../../../shared/call-state.ts';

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

function digitsOf(value) {
  return String(value ?? '').replace(/[^0-9]/g, '');
}

/**
 * Does this call match what was typed?
 *
 * A query that is basically a number is compared digit-to-digit, so "98765"
 * finds "+91 98765 43210". Anything else is a substring over the name, the
 * number, the status, and the outcome word shown in the table.
 */
export function matchesQuery(call, query, lookup = null) {
  const q = String(query ?? '').trim().toLowerCase();
  if (q === '') return true;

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

  const haystack = [
    contact && contact.name,
    contact && contact.company,
    call.from,
    call.to,
    call.status,
    bucketOf(call),
    outcomeOf(call),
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
