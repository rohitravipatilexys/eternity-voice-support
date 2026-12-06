/** Call records keyed by Plivo's CallUUID. */
import type { CallRecord } from '../shared/contracts.ts';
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

/**
 * Update a call that already exists, and do nothing at all otherwise.
 *
 * The counterpart to upsertCall, for callers that have a CallUUID but no
 * business inventing a call record from it. The browser is the only such
 * caller: the leg Plivo rings in the browser carries its own CallUUID, which
 * is not the UUID of the call the webhooks recorded. Routing those through
 * upsertCall minted a second, half-empty row for the same conversation —
 * "Unknown / Unknown", no cause, no duration — sitting in the history beside
 * the real one and counting towards the totals.
 *
 * Resolves to true when something was updated, so the caller can tell the
 * difference between "applied" and "quietly ignored".
 */
export async function patchCall(uuid: string, patch: Partial<CallRecord>) {
  if (!uuid) return false;

  let applied = false;
  await store.mutate((calls) => {
    if (!calls[uuid]) return calls;
    calls[uuid] = { ...calls[uuid], ...patch, updatedAt: now() };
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
