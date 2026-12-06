import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonicalRole } from '../shared/contracts.ts';
import { formatPartyNumber } from '../shared/phone-number.ts';
import { roleOf } from '../server/routes/session-guards.ts';

test('a missing role is an agent', () => {
  assert.equal(canonicalRole('agent'), 'agent');
  assert.equal(canonicalRole('admin'), 'admin');
  assert.equal(canonicalRole(undefined), 'agent');
  assert.equal(roleOf({ session: { role: 'agent' } }), 'agent');
  assert.equal(roleOf({ session: {} }), 'agent');
  assert.equal(roleOf({ session: { role: 'admin' } }), 'admin');
});

test('party numbers share one SIP rule', () => {
  assert.equal(formatPartyNumber('', '91', 'Unknown'), 'Unknown');
  assert.equal(formatPartyNumber('', '91', ''), '');
  assert.equal(formatPartyNumber('echo', '91', 'Unknown'), 'echo');
  assert.equal(formatPartyNumber('sip:918096424449@phone.plivo.com', '91', ''), '+918096424449');
  assert.equal(formatPartyNumber('sip:agent@phone.plivo.com', '91', ''), 'Browser endpoint');
  assert.equal(formatPartyNumber('sip:@phone.plivo.com', '91', ''), '');
  assert.equal(formatPartyNumber('sip:@phone.plivo.com', '91', 'Unknown'), 'Unknown');
});
