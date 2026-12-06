import { toCsv } from '../../../shared/call-csv.ts';

/**
 * Hand the browser a file.
 *
 * A blob URL rather than a data: URL — Chrome caps data: downloads at a size a
 * month of calls would pass — and it is revoked afterwards so the blob does
 * not sit in memory for the life of the tab.
 */
export function downloadCsv(filename, rows) {
  const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  // Safari needs the URL to outlive the click by a tick.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
