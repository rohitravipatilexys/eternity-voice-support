/**
 * CSV for the admin's download.
 *
 * Two things here are not decoration.
 *
 * A cell that begins =, +, - or @ is a FORMULA to Excel, Sheets and Numbers.
 * A contact called "=cmd|..." or a note starting with a minus sign becomes
 * something the spreadsheet evaluates the moment it opens — the long-standing
 * CSV injection problem. Prefixing those cells with an apostrophe makes them
 * text; the apostrophe is not displayed by any of the three.
 *
 * And the byte-order mark: without it Excel on Windows reads the file as the
 * system codepage, so "+91 98765 43210" survives but a contact named Müller
 * does not. Three bytes fix it.
 */

const RISKY_FIRST_CHARACTER = /^[=+\-@\t\r]/;

function cell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (RISKY_FIRST_CHARACTER.test(text)) text = `'${text}`;
  // Doubling the quotes is how a quote is escaped inside a quoted field.
  return `"${text.replace(/"/g, '""')}"`;
}

/** `rows` is an array of arrays; the first is the header. */
export function toCsv(rows) {
  // CRLF, because that is what the spec says and what Excel is happiest with.
  return `﻿${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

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
