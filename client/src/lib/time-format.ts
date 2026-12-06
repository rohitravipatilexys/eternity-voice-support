import { formatDuration, formatIst } from '../../../shared/call-format.ts';

/** "26 Nov, 14:51:09" in Indian Standard Time, or an em dash when there is none. */
export function fmtIst(iso) {
  return formatIst(iso) ?? '—';
}

/** The same instant without the seconds. */
export function fmtIstShort(iso) {
  const full = fmtIst(iso);
  return full === '—' ? full : full.replace(/:\d{2}$/, '');
}

/** mm:ss, or an em dash when there is no duration. */
export function fmtDuration(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return '—';
  return formatDuration(seconds);
}

/**
 * Seconds to show for a call.
 *
 * Uses the current time while the call is still open, so the on-screen clock
 * keeps running. An export must not do this: it leaves the cell empty until
 * the call has ended.
 */
export function callDuration(call) {
  if (typeof call.durationSec === 'number') return call.durationSec;
  if (call.answeredAt) {
    const end = call.endedAt ? new Date(call.endedAt) : new Date();
    return (end.getTime() - new Date(call.answeredAt).getTime()) / 1000;
  }
  return null;
}
