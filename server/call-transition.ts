/**
 * One transition for every call event.
 *
 * Plivo retries callbacks, and dial-events can arrive after hangup. The
 * handlers used to merge a patch on top of a row they had read earlier, so a
 * late answer put an ended call back into in-progress. The decision now
 * happens on the row inside the write queue.
 *
 * Terminal means the call has ended. A later event may fill duration, hangup
 * cause, or a recording, and a provisional "missed" may become "completed"
 * when answer evidence shows up. It may not start ringing again.
 */
import type { CallRecord } from '../shared/contracts.ts';

const TERMINAL = new Set([
  'completed',
  'rejected',
  'missed',
  'no-answer',
  'busy',
  'failed',
  'cancel',
  'cancelled',
]);

export type CallEvent =
  | {
      type: 'start';
      at: string;
      from: string | null;
      to: string | null;
      direction: string;
      status: 'ringing' | 'in-progress';
      answeredAt: string | null;
    }
  | { type: 'answer'; at: string }
  | { type: 'hangup'; at: string; cause: string | null; durationSec: number | null }
  | { type: 'dial-status'; at: string; status: string }
  | { type: 'browser'; at: string; status: 'in-progress' | 'completed' | 'rejected' }
  | { type: 'recording'; at: string; url: string; id: string | null; seconds: number | null };

function isTerminal(status) {
  return TERMINAL.has(String(status || ''));
}

/** A known terminal status, or an end time already written on the row. */
function hasEnded(row: CallRecord) {
  return Boolean(row.endedAt) || isTerminal(row.status);
}

function blank(uuid: string, at: string): CallRecord {
  return {
    uuid,
    from: null,
    to: null,
    direction: 'inbound',
    status: 'ringing',
    startedAt: at,
    answeredAt: null,
    endedAt: null,
    hangupCause: null,
    durationSec: null,
  };
}

/**
 * Answer evidence. Sets the first answeredAt, and lifts a provisional miss
 * to completed without clearing endedAt. An open call becomes in-progress.
 * Any other ended call stays ended.
 */
function noteAnswer(row: CallRecord, at: string) {
  if (!row.answeredAt) row.answeredAt = at;
  if (row.status === 'missed') row.status = 'completed';
  else if (!hasEnded(row)) row.status = 'in-progress';
}

function hangupStatus(row: CallRecord) {
  if (row.status === 'rejected') return 'rejected';
  if (row.answeredAt) return 'completed';
  if (isTerminal(row.status) && row.status !== 'missed') return row.status;
  if (!row.status || row.status === 'ringing' || row.status === 'in-progress') return 'missed';
  return row.status;
}

function applyStart(uuid: string, existing: CallRecord | null, event: Extract<CallEvent, { type: 'start' }>) {
  if (!existing) {
    return {
      ...blank(uuid, event.at),
      from: event.from,
      to: event.to,
      direction: event.direction || 'inbound',
      status: event.status,
      answeredAt: event.answeredAt,
    };
  }
  const row = { ...existing };
  if (event.from) row.from = event.from;
  if (event.to) row.to = event.to;
  if (event.direction) row.direction = event.direction;
  if (hasEnded(row)) {
    if (event.answeredAt) noteAnswer(row, event.answeredAt);
    return row;
  }
  if (event.status === 'in-progress') {
    noteAnswer(row, event.answeredAt || event.at);
    return row;
  }
  if (row.status !== 'in-progress') row.status = 'ringing';
  return row;
}

function applyHangup(uuid: string, existing: CallRecord | null, event: Extract<CallEvent, { type: 'hangup' }>) {
  const row = existing ? { ...existing } : blank(uuid, event.at);
  if (!row.endedAt) row.endedAt = event.at;
  if (!row.hangupCause && event.cause) row.hangupCause = event.cause;
  if ((row.durationSec === null || row.durationSec === undefined) && event.durationSec !== null) {
    row.durationSec = event.durationSec;
  }
  row.status = hangupStatus(row);
  return row;
}

function applyDial(uuid: string, existing: CallRecord | null, event: Extract<CallEvent, { type: 'dial-status' }>) {
  const row = existing ? { ...existing } : blank(uuid, event.at);
  const dial = event.status || 'no-answer';
  if (!row.endedAt) row.endedAt = event.at;
  if (row.status === 'rejected') return row;
  if (row.answeredAt) {
    if (!isTerminal(row.status) || row.status === 'missed') row.status = 'completed';
    return row;
  }
  if (!isTerminal(row.status) || row.status === 'missed') row.status = dial;
  return row;
}

/**
 * Browser leg. Unknown UUIDs create nothing: that leg's id is not the id the
 * webhooks stored, and inventing a row from it duplicated the call.
 */
function applyBrowser(existing: CallRecord | null, event: Extract<CallEvent, { type: 'browser' }>) {
  if (!existing) return null;
  const row = { ...existing };
  if (event.status === 'in-progress') {
    noteAnswer(row, event.at);
    return row;
  }
  if (!row.endedAt) row.endedAt = event.at;
  if (event.status === 'rejected') {
    if (!isTerminal(row.status) || row.status === 'missed') row.status = 'rejected';
    return row;
  }
  if (!isTerminal(row.status) || row.status === 'missed') row.status = 'completed';
  return row;
}

function applyRecording(uuid: string, existing: CallRecord | null, event: Extract<CallEvent, { type: 'recording' }>) {
  const row = existing ? { ...existing } : blank(uuid, event.at);
  if (event.url) row.recordingUrl = event.url;
  if (event.id) row.recordingId = event.id;
  if (event.seconds !== null && event.seconds !== undefined) row.recordingSeconds = event.seconds;
  return row;
}

export function transitionCall(uuid: string, existing: CallRecord | null, event: CallEvent): CallRecord | null {
  switch (event.type) {
    case 'start':
      return applyStart(uuid, existing, event);
    case 'answer': {
      const row = existing ? { ...existing } : blank(uuid, event.at);
      noteAnswer(row, event.at);
      return row;
    }
    case 'hangup':
      return applyHangup(uuid, existing, event);
    case 'dial-status':
      return applyDial(uuid, existing, event);
    case 'browser':
      return applyBrowser(existing, event);
    case 'recording':
      return applyRecording(uuid, existing, event);
    default:
      return existing;
  }
}
