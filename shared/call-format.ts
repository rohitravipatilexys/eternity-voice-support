/**
 * "26 Nov, 14:51:09" in Indian Standard Time.
 *
 * Null when the value is missing or not a time. The screen shows an em dash
 * for that, and an export leaves the cell empty.
 */
export function formatIst(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;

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

/** mm:ss. Callers decide what to show when there is no duration. */
export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
