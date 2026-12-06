import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

process.env.PLIVO_AUTH_TOKEN = 'test-token';
process.env.PUBLIC_URL = 'https://voice.example.test';
const { verifyPlivoWebhook } = await import('../server/plivo-signature.ts');

function check(method, path, body, signedMessage, nonce, token = 'test-token') {
  const signature = signedMessage && createHmac('sha256', token)
    .update(signedMessage).digest('base64');
  const headers = {
    'X-Plivo-Signature-V3-Nonce': nonce,
    'X-Plivo-Signature-V3': signature,
  };
  const req = {
    method, originalUrl: path, body,
    get: (name) => headers[name],
    is: (type) => type === 'application/x-www-form-urlencoded',
  };
  return verifyPlivoWebhook(req, { sendStatus: (code) => code }, () => 200);
}

test('checks GET and form POST signatures against the public URL and signed fields', () => {
  const getMessage = 'https://voice.example.test/plivo/answer?From=customer&To=+91234.get-nonce';
  assert.equal(check('GET', '/plivo/answer?To=%2B91234&From=customer', {},
    getMessage, 'get-nonce'), 200);
  assert.equal(check('GET', '/plivo/answer?To=%2B91234&From=customer', {},
    getMessage, 'get-nonce'), 403);
  assert.equal(check('POST', '/plivo/answer', { To: '+91234', From: 'customer' },
    'https://voice.example.test/plivo/answer?FromcustomerTo+91234.post-nonce', 'post-nonce'), 200);
  const message = 'https://voice.example.test/plivo/recording?uuid=abc.RecordUrlhttps://example.test/audio.rec-nonce';
  assert.equal(check('POST', '/plivo/recording?uuid=abc',
    { RecordUrl: 'https://example.test/audio' }, message, 'rec-nonce'), 200);
  assert.equal(check('POST', '/plivo/recording?uuid=abc',
    { RecordUrl: 'https://example.test/changed' }, message, 'rec-nonce'), 403);
  assert.equal(check('GET', '/plivo/answer', {}, undefined, 'missing-sig'), 403);
});

test('rejects a signature made with a different account token', () => {
  const path = '/plivo/answer';
  const message = 'https://voice.example.test/plivo/answer.wrong-token';
  assert.equal(check('GET', path, {}, message, 'wrong-token', 'other-account-token'), 403);
  assert.equal(check('GET', path, {}, message, 'wrong-token'), 200);
});

test('binds a signature to the callback path and query values', () => {
  const nonce = 'modified-url';
  const message = 'https://voice.example.test/plivo/recording?uuid=original.modified-url';
  assert.equal(check('GET', '/plivo/hangup?uuid=original', {}, message, nonce), 403);
  assert.equal(check('GET', '/plivo/recording?uuid=changed', {}, message, nonce), 403);
  assert.equal(check('GET', '/plivo/recording?uuid=original', {}, message, nonce), 200);
});
