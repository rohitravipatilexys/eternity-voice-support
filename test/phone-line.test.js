import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  updatePhoneLine,
  releasePhoneLineForSession,
  resetPhoneLine,
  LEASE_MS,
  BUSY_LEASE_MS,
} from '../server/phone-line.js';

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
