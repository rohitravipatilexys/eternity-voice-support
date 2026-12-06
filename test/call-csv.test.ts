import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adminCallCsvRows } from '../client/src/pages/admin-call-csv.ts';
import { toCsv } from '../shared/call-csv.ts';
import type { CallRecord } from '../shared/contracts.ts';

const call: CallRecord = {
  uuid: 'call-123',
  from: '9876543210',
  to: '+918031792130',
  direction: 'inbound',
  status: 'completed',
  startedAt: '2026-01-02T04:00:00.000Z',
  answeredAt: '2026-01-02T04:00:05.000Z',
  endedAt: '2026-01-02T04:01:09.000Z',
  durationSec: 64,
  hangupCause: null,
  recordingUrl: 'https://example.com/recording.mp3',
};

const header = '"Call ID","Date and time (IST)","Direction","Contact","Number","Outcome","Duration","Recording"';
const row = `"call-123","02 Jan, 09:30:00","Incoming","'=Acme ""Desk""","'+919876543210","Answered","01:04","Saved"`;

test('admin call download writes eight columns and aligns the call row', () => {
  const rows = adminCallCsvRows([call], () => ({ name: '=Acme "Desk"' }), '+91');
  assert.equal(toCsv(rows), `\uFEFF${header}\r\n${row}\r\n`);
});

test('ZIP manifest adds the recording filename and checksum to the call row', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-csv-'));
  try {
    process.env.DATA_DIR = dir;
    process.env.COUNTRY_CODE = '+91';
    process.env.RECORDING_FORMAT = 'mp3';
    const { createContact } = await import('../server/contacts.ts');
    const { callsToCsv } = await import('../server/call-list.ts');
    await createContact({ name: '=Acme "Desk"', number: call.from });
    const checksum = 'a'.repeat(64);
    const csv = await callsToCsv([call], new Map([[call.uuid, checksum]]));
    assert.equal(csv,
      `\uFEFF${header},"Recording file","SHA-256"\r\n` +
      `${row},"recordings/2026-01-02-04-00-00_call-123.mp3","${checksum}"\r\n`,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
