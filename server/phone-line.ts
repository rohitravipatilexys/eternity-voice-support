/**
 * One browser may register the shared Plivo endpoint at a time.
 *
 * The idle lease is longer than Chrome's one-minute background-timer clamp.
 * A tab that is not in front still has to refresh the lease, and a 15s lease
 * expired while the console was hidden, which logged that tab out of Plivo.
 *
 * A live call reports busy on each poll. If those polls stall, the line stays
 * with that tab until the longer busy lease elapses, so a hidden in-progress
 * call is not handed to someone who clicked Take over.
 */
import type { PhoneLineAction, PhoneLineState } from '../shared/contracts.ts';

export const LEASE_MS = 3 * 60 * 1000;
export const BUSY_LEASE_MS = 30 * 60 * 1000;

let owner: { id: string; expires: number; busy: boolean } | undefined;
let waiting: { id: string; expires: number } | undefined;

function leaseMs(busy) {
  return busy ? BUSY_LEASE_MS : LEASE_MS;
}

/** Session ids can contain ":"; the tab id is the segment after the last one. */
function sessionOf(id) {
  const splitAt = id.lastIndexOf(':');
  return splitAt === -1 ? '' : id.slice(0, splitAt);
}

export function resetPhoneLine() {
  owner = undefined;
  waiting = undefined;
}

/** Sign-out drops whatever this session holds, including a waiting takeover. */
export function releasePhoneLineForSession(sessionId) {
  if (!sessionId) return;
  if (owner && sessionOf(owner.id) === sessionId) owner = undefined;
  if (waiting && sessionOf(waiting.id) === sessionId) waiting = undefined;
}

export function updatePhoneLine(id: string, action: PhoneLineAction, busy: boolean, now = Date.now()): PhoneLineState {
  if (owner?.expires <= now) owner = undefined;
  if (waiting?.expires <= now) waiting = undefined;

  if (action === 'release' && owner?.id === id) owner = undefined;
  if (action === 'release') return 'standby';

  if (owner?.id === id) {
    owner.busy = busy;
    owner.expires = now + leaseMs(busy);
    if (waiting && !busy) return 'disconnect';
    return 'active';
  }

  if (!owner && (!waiting || waiting.id === id) && action !== 'watch') {
    owner = { id, busy, expires: now + leaseMs(busy) };
    waiting = undefined;
    return 'active';
  }

  if (action === 'takeover' && (!waiting || waiting.id === id)) {
    waiting = { id, expires: now + LEASE_MS };
    return 'waiting';
  }
  return 'standby';
}
