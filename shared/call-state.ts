import type { CallRecord } from './contracts.ts';

export function isOutbound(call: Pick<CallRecord, 'direction'>) {
  return String(call.direction || 'inbound').toLowerCase().startsWith('out');
}

/** On an inbound call the console is the "to", so the person is the "from". */
export function otherParty(call: Pick<CallRecord, 'direction' | 'from' | 'to'>) {
  return isOutbound(call) ? call.to : call.from;
}

/** Plivo's dial status first; whether it was answered second. */
export function outcomeOf(call: Pick<CallRecord, 'direction' | 'status' | 'answeredAt'>) {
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

export function recordingStateOf(
  call: Pick<CallRecord, 'recordingUrl' | 'answeredAt' | 'endedAt'>,
  now = Date.now(),
) {
  if (call.recordingUrl) return 'Saved';
  if (!call.answeredAt) return 'No audio';
  if (!call.endedAt) return 'In call';
  const ended = new Date(call.endedAt).getTime();
  if (Number.isFinite(ended) && now - ended > RECORDING_OVERDUE_MS) return 'Pending, overdue';
  return 'Pending';
}
