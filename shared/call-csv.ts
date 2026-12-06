/** CSV serialization and column names for the browser and recording archive. */

const RISKY_FIRST_CHARACTER = /^[=+\-@\t\r]/;

/**
 * One cell.
 *
 * Prefix values that a spreadsheet might interpret as formulas with an
 * apostrophe. This also keeps the leading plus on international phone numbers.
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

/** The eight columns in the on-screen call history download. */
export const ADMIN_CALL_COLUMNS = [
  'Call ID',
  'Date and time (IST)',
  'Direction',
  'Contact',
  'Number',
  'Outcome',
  'Duration',
  'Recording',
];

/**
 * The ZIP manifest and downloads range CSV both use these ten columns.
 * The range CSV includes the recording filename when available and leaves SHA-256 blank.
 */
export const CALL_COLUMNS = [
  ...ADMIN_CALL_COLUMNS,
  'Recording file',
  'SHA-256',
];

/**
 * One row for the ZIP manifest or downloads range CSV.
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
