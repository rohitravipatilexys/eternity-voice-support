/** Call records keyed by Plivo's CallUUID. */
import type { CallRecord } from '../shared/contracts.ts';
import { transitionCall, type CallEvent } from './call-transition.ts';
import { config } from './config.ts';
import { jsonFile } from './json-file.ts';

const store = jsonFile<CallRecord>(() => config.dataFile);

export function now() {
  return new Date().toISOString();
}

export async function getCalls() {
  return store.read();
}

export async function getCall(uuid) {
  if (!uuid) return null;
  const calls = await store.read();
  return calls[uuid] || null;
}

const COMPARED = [
  'from', 'to', 'direction', 'status', 'startedAt', 'answeredAt', 'endedAt',
  'hangupCause', 'durationSec', 'recordingUrl', 'recordingId', 'recordingSeconds',
];

function sameCall(left, right) {
  return COMPARED.every((key) => (left[key] ?? null) === (right[key] ?? null));
}

/**
 * Apply one call event to the current row, inside the write queue.
 *
 * A duplicate that changes nothing does not bump updatedAt. Resolves to true
 * when the row was created or changed.
 */
export async function applyCallEvent(uuid: string, event: CallEvent) {
  if (!uuid) return false;

  let applied = false;
  await store.mutate((calls) => {
    const existing = calls[uuid] || null;
    const next = transitionCall(uuid, existing, event);
    if (!next) return calls;
    if (existing && sameCall(existing, next)) return calls;
    calls[uuid] = { ...next, uuid, updatedAt: now() };
    applied = true;
    return calls;
  });
  return applied;
}

/** Create or update one record, keyed by Plivo's CallUUID. */
export async function upsertCall(uuid: string, patch: Partial<CallRecord>) {
  if (!uuid) return;
  await store.mutate((calls) => {
    const existing = calls[uuid] || {
      uuid,
      from: null,
      to: null,
      direction: 'inbound',
      status: 'ringing',
      startedAt: now(),
      answeredAt: null,
      endedAt: null,
      hangupCause: null,
      durationSec: null,
    };
    calls[uuid] = { ...existing, ...patch, updatedAt: now() };
    return calls;
  });
}

/**
 * Newest first.
 *
 * Exports call this with no cutoff and receive the whole file. The console
 * poll passes `since` (an updatedAt or startedAt it already has) so a 2s
 * refresh does not re-download history that has not changed.
 */
export async function listCalls(limit = Infinity, since = '') {
  const calls = await store.read();
  const cutoff = String(since || '');
  return Object.values(calls)
    .filter((call) => {
      if (!cutoff) return true;
      return String(call.updatedAt || call.startedAt || '') >= cutoff;
    })
    .sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')))
    .slice(0, limit);
}

export async function countCalls() {
  return Object.keys(await store.read()).length;
}
