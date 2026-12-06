/**
 * Call store — a JSON file, same shape as the PHP build's data/calls.json.
 *
 * The PHP version uses flock() because Apache hands each request to its own
 * process. Node serves everything from one process, so the race is between
 * interleaved async handlers rather than between processes. A promise chain
 * serialises them; writing to a temp file and renaming means a crash halfway
 * through leaves the old file intact instead of a truncated one.
 *
 * Still deliberately boring, and still only fine for demo volumes. Real
 * traffic belongs in SQLite or MySQL.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

/** Tail of the promise chain — every mutation queues behind the last one. */
let queue = Promise.resolve();

function ensureDir() {
  const dir = path.dirname(config.dataFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function readAll() {
  try {
    const raw = await fsp.readFile(config.dataFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Call store must contain an object keyed by call ID');
    }
    return parsed;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

async function writeAll(calls) {
  ensureDir();
  const tmp = `${config.dataFile}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(calls, null, 2), 'utf8');
  await fsp.rename(tmp, config.dataFile);
}

/** Read-modify-write, serialised. `mutator` gets the object and returns it. */
function mutate(mutator) {
  const next = queue.then(async () => {
    const calls = await readAll();
    const updated = (await mutator(calls)) || calls;

    await writeAll(updated);
    return updated;
  });
  // keep the chain alive even if one mutation throws
  queue = next.catch(() => {});
  return next;
}

export function now() {
  return new Date().toISOString();
}

export async function getCalls() {
  return readAll();
}

export async function getCall(uuid) {
  if (!uuid) return null;
  const calls = await readAll();
  return calls[uuid] || null;
}

/** Create or update one record, keyed by Plivo's CallUUID. */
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
export async function patchCall(uuid, patch) {
  if (!uuid) return false;

  let applied = false;
  await mutate((calls) => {
    if (!calls[uuid]) return calls;
    calls[uuid] = { ...calls[uuid], ...patch, updatedAt: now() };
    applied = true;
    return calls;
  });
  return applied;
}

export async function upsertCall(uuid, patch) {
  if (!uuid) return;
  await mutate((calls) => {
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
  const calls = await readAll();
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
  return Object.keys(await readAll()).length;
}
