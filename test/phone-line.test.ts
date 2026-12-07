import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  updatePhoneLine,
  releasePhoneLineForSession,
  resetPhoneLine,
  LEASE_MS,
  BUSY_LEASE_MS,
} from '../server/phone-line.ts';

test('a second tab waits for explicit handoff and a busy owner keeps the line', () => {
  resetPhoneLine();
  assert.equal(updatePhoneLine('A', 'claim', false, 0), 'active');
  assert.equal(updatePhoneLine('B', 'claim', false, 1), 'standby');
  assert.equal(updatePhoneLine('B', 'takeover', false, 2), 'waiting');
  assert.equal(updatePhoneLine('A', 'watch', true, 3), 'active');
  assert.equal(updatePhoneLine('A', 'watch', false, 4), 'disconnect');
  assert.equal(updatePhoneLine('B', 'takeover', false, 5), 'waiting');
  updatePhoneLine('A', 'release', false, 6);
  assert.equal(updatePhoneLine('B', 'takeover', false, 7), 'active');
  assert.equal(updatePhoneLine('A', 'watch', false, 8), 'standby');
  assert.equal(updatePhoneLine('C', 'claim', false, 7 + LEASE_MS), 'active');
});

test('a busy lease outlasts the idle lease, and sign-out frees the line', () => {
  resetPhoneLine();
  assert.equal(updatePhoneLine('sess:tab', 'claim', true, 0), 'active');
  assert.equal(updatePhoneLine('other', 'claim', false, LEASE_MS + 1), 'standby');
  assert.equal(updatePhoneLine('other', 'claim', false, BUSY_LEASE_MS), 'active');

  resetPhoneLine();
  assert.equal(updatePhoneLine('sess:tab', 'claim', false, 0), 'active');
  releasePhoneLineForSession('sess');
  assert.equal(updatePhoneLine('other', 'claim', false, 1), 'active');
});

test('a heartbeat renews an idle lease and watch cannot claim an expired lease', () => {
  resetPhoneLine();
  assert.equal(updatePhoneLine('A', 'claim', false, 0), 'active');
  const heartbeat = LEASE_MS - 1;
  assert.equal(updatePhoneLine('A', 'watch', false, heartbeat), 'active');
  assert.equal(updatePhoneLine('B', 'claim', false, LEASE_MS), 'standby');
  assert.equal(updatePhoneLine('A', 'watch', false, heartbeat + LEASE_MS), 'standby');
  assert.equal(updatePhoneLine('B', 'claim', false, heartbeat + LEASE_MS), 'active');
});

test('the first takeover request holds its place and stale releases leave the new owner alone', () => {
  resetPhoneLine();
  assert.equal(updatePhoneLine('first:tab', 'claim', false, 0), 'active');
  assert.equal(updatePhoneLine('second:tab', 'takeover', false, 1), 'waiting');
  assert.equal(updatePhoneLine('third:tab', 'takeover', false, 1), 'standby');
  assert.equal(updatePhoneLine('first:tab', 'watch', false, 2), 'disconnect');
  updatePhoneLine('first:tab', 'release', false, 3);
  assert.equal(updatePhoneLine('third:tab', 'claim', false, 4), 'standby');
  assert.equal(updatePhoneLine('second:tab', 'takeover', false, 5), 'active');
  updatePhoneLine('first:tab', 'release', false, 6);
  releasePhoneLineForSession('first');
  assert.equal(updatePhoneLine('third:tab', 'claim', false, 7), 'standby');
  assert.equal(updatePhoneLine('second:tab', 'watch', false, 8), 'active');
});

test('an abandoned takeover request stops reserving the line when its lease expires', () => {
  resetPhoneLine();
  assert.equal(updatePhoneLine('A', 'claim', false, 0), 'active');
  assert.equal(updatePhoneLine('B', 'takeover', false, 1), 'waiting');
  updatePhoneLine('A', 'release', false, 2);
  assert.equal(updatePhoneLine('C', 'claim', false, LEASE_MS), 'standby');
  assert.equal(updatePhoneLine('C', 'claim', false, LEASE_MS + 1), 'active');
});

test('a withdrawn takeover does not strand the line with nobody holding it', () => {
  resetPhoneLine();
  assert.equal(updatePhoneLine('A', 'claim', true, 0), 'active');
  assert.equal(updatePhoneLine('B', 'takeover', false, 1), 'waiting');

  // B cancels, or its tab closes - either way it releases.
  assert.equal(updatePhoneLine('B', 'release', false, 2), 'standby');

  /* A's call ends. Before the release cleared the waiting entry too, this
     returned 'disconnect': A handed the line to a tab that was no longer
     there, then could not reclaim it, so no browser held the line and
     inbound calls rang nowhere until the stale request expired. */
  assert.equal(updatePhoneLine('A', 'claim', false, 3), 'active');
  assert.equal(updatePhoneLine('A', 'claim', false, 4), 'active');
});

test('a withdrawn takeover leaves a genuine second request alone', () => {
  resetPhoneLine();
  assert.equal(updatePhoneLine('A', 'claim', true, 0), 'active');
  assert.equal(updatePhoneLine('B', 'takeover', false, 1), 'waiting');
  assert.equal(updatePhoneLine('B', 'release', false, 2), 'standby');
  assert.equal(updatePhoneLine('C', 'takeover', false, 3), 'waiting');
  // C still wants it, so A must still be told to hand over.
  assert.equal(updatePhoneLine('A', 'claim', false, 4), 'disconnect');
  updatePhoneLine('A', 'release', false, 5);
  assert.equal(updatePhoneLine('C', 'takeover', false, 6), 'active');
});

test('releasing while holding the line does not clear someone else request', () => {
  resetPhoneLine();
  assert.equal(updatePhoneLine('A', 'claim', false, 0), 'active');
  assert.equal(updatePhoneLine('B', 'takeover', false, 1), 'waiting');
  // A releases; B's request must survive and be honoured.
  assert.equal(updatePhoneLine('A', 'release', false, 2), 'standby');
  assert.equal(updatePhoneLine('B', 'takeover', false, 3), 'active');
});
