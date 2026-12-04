/**
 * The call list as CSV, written once and used from both sides.
 *
 * The server needs it for the calls.csv inside a ZIP; the browser needs it
 * for the Download button on the All calls screen. Two renderers would drift,
 * and the first anyone would notice is a column that means one thing in the
 * archive and another on screen.
 *
 * Nothing here touches the DOM, Node, or any config, so it imports cleanly
 * into both. Formatting that depends on the phone book (turning a number into
 * a name) stays with the caller, which is the only part the two sides do
 * differently: the browser has the contacts loaded, the server looks them up.
 */

const RISKY_FIRST_CHARACTER = /^[=+\-@\t\r]/;

/**
 * One cell.
 *
 * A value beginning =, +, - or @ is a FORMULA to Excel, Sheets and Numbers.
 * A contact called "=cmd|..." or a phone number starting with a plus becomes
 * something the spreadsheet evaluates the moment it opens — the long-standing
 * CSV injection problem, and the reason "+91…" would otherwise arrive as a
 * number with the plus eaten. The apostrophe makes it text and none of the
 * three display it.
 */
export function cell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (RISKY_FIRST_CHARACTER.test(text)) text = `'${text}`;
  // Doubling is how a quote is escaped inside a quoted field.
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Rows to a CSV document.
 *
 * CRLF because that is what the format says and what Excel is happiest with,
 * and a byte-order mark because without one Excel on Windows reads the file
 * as the system codepage — "+91 98765 43210" survives that, a contact named
 * Müller does not.
 */
export function toCsv(rows) {
  return `﻿${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

/**
 * The columns, in the order the requirements list them.
 *
 * SHA-256 is last and is filled in only for an archive, where the bytes are
 * in hand as each file is added. On a call list downloaded on its own it is
 * blank rather than absent: the same spreadsheet shape either way, and a
 * reader can see there was a column rather than wondering which one moved.
 */
export const CALL_COLUMNS = [
  'Call ID',
  'Date and time (IST)',
  'Direction',
  'Contact',
  'Number',
  'Outcome',
  'Duration',
  'Recording',
  'Recording file',
  'SHA-256',
];

/**
 * One row. `call` is already reduced to display values by the caller, because
 * the two sides get them from different places.
 */
export function callRow(values) {
  return [
    values.id || '',
    values.at || '',
    values.direction || '',
    values.contact || '',
    values.number || '',
    values.outcome || '',
    values.duration || '',
    values.recording || '',
    values.file || '',
    values.sha256 || '',
  ];
}
