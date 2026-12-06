import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const dir = await mkdtemp(join(tmpdir(), 'eternity-transitions-'));
process.env.DATA_DIR = dir;
const { applyCallEvent, getCall } = await import('../server/store.ts');

test.after(() => rm(dir, { recursive: true, force: true }));

const T1 = '2026-01-01T00:00:01.000Z';
const T2 = '2026-01-01T00:00:02.000Z';
const T3 = '2026-01-01T00:00:03.000Z';

function answer(uuid, at) {
  return applyCallEvent(uuid, { type: 'answer', at });
}

function hangup(uuid: string, at: string, extra: { cause?: string; durationSec?: number } = {}) {
  return applyCallEvent(uuid, {
    type: 'hangup',
    at,
    cause: extra.cause ?? 'NORMAL_CLEARING',
    durationSec: extra.durationSec ?? null,
  });
}

test('a duplicate answer keeps the first answeredAt', async () => {
  await applyCallEvent('dup', {
    type: 'start', at: T1, from: '+1', to: '+2', direction: 'inbound', status: 'ringing', answeredAt: null,
  });
  assert.equal(await answer('dup', T2), true);
  assert.equal(await answer('dup', T3), false);
  const row = await getCall('dup');
  assert.equal(row.status, 'in-progress');
  assert.equal(row.answeredAt, T2);
  assert.equal(row.endedAt, null);
});

test('a late answer after hangup completes a provisional miss and leaves it ended', async () => {
  await applyCallEvent('late', {
    type: 'start', at: T1, from: '+1', to: '+2', direction: 'inbound', status: 'ringing', answeredAt: null,
  });
  await hangup('late', T2, { durationSec: 4 });
  await answer('late', T3);
  await applyCallEvent('late', {
    type: 'start', at: T3, from: '+1', to: '+2', direction: 'inbound', status: 'ringing', answeredAt: null,
  });
  const row = await getCall('late');
  assert.equal(row.status, 'completed');
  assert.equal(row.answeredAt, T3);
  assert.equal(row.endedAt, T2);
  assert.equal(row.durationSec, 4);
  assert.notEqual(row.status, 'in-progress');
  assert.notEqual(row.status, 'ringing');
});

test('overlapping answer and hangup updates both land on an ended completed call', async () => {
  await Promise.all([
    answer('race', T1),
    hangup('race', T2, { cause: 'NORMAL_CLEARING', durationSec: 8 }),
  ]);
  const row = await getCall('race');
  assert.equal(row.status, 'completed');
  assert.equal(row.answeredAt, T1);
  assert.equal(row.endedAt, T2);
  assert.equal(row.durationSec, 8);
  assert.equal(row.hangupCause, 'NORMAL_CLEARING');
});

test('a duplicate hangup does not move endedAt or the first duration', async () => {
  await hangup('again', T1, { durationSec: 3, cause: 'ORIGINATOR_CANCEL' });
  await hangup('again', T2, { durationSec: 9, cause: 'NORMAL_CLEARING' });
  const row = await getCall('again');
  assert.equal(row.endedAt, T1);
  assert.equal(row.durationSec, 3);
  assert.equal(row.hangupCause, 'ORIGINATOR_CANCEL');
  assert.equal(row.status, 'missed');
});

test('a browser in-progress update cannot reopen an ended call or invent a row', async () => {
  assert.equal(await applyCallEvent('phantom', { type: 'browser', status: 'in-progress', at: T1 }), false);
  assert.equal(await getCall('phantom'), null);

  await hangup('browser', T1);
  await applyCallEvent('browser', { type: 'browser', status: 'in-progress', at: T3 });
  const missed = await getCall('browser');
  assert.equal(missed.status, 'completed');
  assert.equal(missed.endedAt, T1);
  assert.equal(missed.answeredAt, T3);

  await applyCallEvent('browser', { type: 'browser', status: 'in-progress', at: '2026-01-01T00:00:09.000Z' });
  const again = await getCall('browser');
  assert.equal(again.answeredAt, T3);
  assert.equal(again.endedAt, T1);
  assert.notEqual(again.status, 'in-progress');
});

test('recording metadata can arrive after hangup without moving the end time', async () => {
  await hangup('rec', T1);
  const ended = (await getCall('rec')).endedAt;
  await applyCallEvent('rec', {
    type: 'recording',
    at: T2,
    url: 'https://media.plivo.com/rec.mp3',
    id: 'rid',
    seconds: 12,
  });
  const row = await getCall('rec');
  assert.equal(row.status, 'missed');
  assert.equal(row.endedAt, ended);
  assert.equal(row.recordingUrl, 'https://media.plivo.com/rec.mp3');
  assert.equal(row.recordingId, 'rid');
  assert.equal(row.recordingSeconds, 12);
});

test('a recording that arrives before the call row is kept through start and hangup', async () => {
  await applyCallEvent('early-rec', {
    type: 'recording',
    at: T1,
    url: 'https://media.plivo.com/early.mp3',
    id: 'early-id',
    seconds: 9,
  });
  await applyCallEvent('early-rec', {
    type: 'start',
    at: T2,
    from: '+15550001',
    to: '+15550002',
    direction: 'inbound',
    status: 'ringing',
    answeredAt: null,
  });
  await hangup('early-rec', T3, { durationSec: 9 });
  const row = await getCall('early-rec');
  assert.equal(row.status, 'missed');
  assert.equal(row.from, '+15550001');
  assert.equal(row.endedAt, T3);
  assert.equal(row.recordingUrl, 'https://media.plivo.com/early.mp3');
  assert.equal(row.recordingId, 'early-id');
  assert.equal(row.recordingSeconds, 9);
  assert.equal(await applyCallEvent('no-such-browser', {
    type: 'browser', status: 'completed', at: T1,
  }), false);
});

test('an ended row with an unrecognised status does not become active again', async () => {
  await applyCallEvent('weird', { type: 'dial-status', at: T1, status: 'timeout' });
  const opened = await getCall('weird');
  assert.equal(opened.status, 'timeout');
  assert.equal(opened.endedAt, T1);

  await applyCallEvent('weird', {
    type: 'start', at: T2, from: '+1', to: '+2', direction: 'inbound', status: 'ringing', answeredAt: null,
  });
  await applyCallEvent('weird', { type: 'answer', at: T3 });
  await applyCallEvent('weird', { type: 'browser', status: 'in-progress', at: T3 });
  const row = await getCall('weird');
  assert.equal(row.endedAt, T1);
  assert.notEqual(row.status, 'ringing');
  assert.notEqual(row.status, 'in-progress');
});
