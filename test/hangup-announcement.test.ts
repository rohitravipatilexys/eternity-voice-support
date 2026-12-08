import { listeningPort } from './listening-port.ts';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';

/**
 * The caller used to hear "sorry, all our agents are busy" the instant the
 * agent hung up on a perfectly normal conversation, and again whenever a
 * call was declined.
 *
 * The cause was ordering, not wording: the announcement sat after </Dial> in
 * the answer XML, and Plivo plays whatever follows a <Dial> once the dial
 * ends — whether it ended because nobody picked up or because two people
 * finished talking. These tests pin the shape that fixes it, because the
 * mistake is an easy one to make again: putting anything after </Dial> looks
 * like a fallback and behaves like an epilogue.
 */

const TOKEN = 'local-test-token';
const PUBLIC_URL = 'https://voice.example.test';

async function startServer(t) {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-hangup-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  Object.assign(process.env, {
    DATA_DIR: dir,
    PLIVO_AUTH_TOKEN: TOKEN,
    PUBLIC_URL,
    ENDPOINT_USERNAME: 'local-test-agent',
  });
  const { verifyPlivoWebhook } = await import('../server/plivo-signature.ts');
  const { plivoRouter } = await import('../server/routes/plivo.ts');
  const app = express();
  app.use(express.urlencoded({ extended: true }));
  app.use('/plivo', verifyPlivoWebhook, plivoRouter);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${listeningPort(server)}`;
}

/** Plivo signs the URL plus the sorted POST fields; so must the test. */
async function post(origin: string, path: string, fields: Record<string, string>) {
  const nonce = `${path}-${Math.random().toString(36).slice(2)}`;
  const fieldString = Object.keys(fields)
    .sort()
    .map((key) => key + fields[key])
    .join('');
  const message = `${PUBLIC_URL}${path}?${fieldString}.${nonce}`;
  const signature = createHmac('sha256', TOKEN).update(message).digest('base64');
  const response = await fetch(`${origin}${path}`, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: {
      'X-Plivo-Signature-V3-Nonce': nonce,
      'X-Plivo-Signature-V3': signature,
    },
  });
  return { status: response.status, body: await response.text() };
}

test('the answer XML says nothing after the dial, and hands the ending to dial-done', async (t) => {
  const origin = await startServer(t);

  const { body } = await post(origin, '/plivo/answer', {
    CallUUID: 'inbound-1',
    From: '+919000000001',
    To: '+918031792130',
    Direction: 'inbound',
  });

  // The bug in one assertion: anything after </Dial> plays on every outcome.
  const afterDial = body.slice(body.indexOf('</Dial>') + '</Dial>'.length);
  assert.ok(
    !afterDial.includes('<Speak'),
    `nothing may follow </Dial> on an inbound call, found: ${afterDial.trim()}`,
  );
  assert.ok(!body.includes('unable to take'), 'the announcement must not be in the answer XML');

  // redirect="true" is what makes dial-done's reply the rest of the call.
  assert.match(body, /<Dial[^>]*redirect="true"/);
  assert.match(body, /<Dial[^>]*action="[^"]*\/plivo\/dial-done"/);
});

test('a call the agent answered and hung up ends in silence', async (t) => {
  const origin = await startServer(t);

  const { status, body } = await post(origin, '/plivo/dial-done', {
    CallUUID: 'inbound-2',
    DialStatus: 'completed',
  });

  assert.equal(status, 200);
  assert.ok(!body.includes('<Speak'), `a completed call must end silently, got: ${body}`);
  assert.match(body, /<Response\s*\/>/);
});

test('every way of not answering gets the same announcement', async (t) => {
  const origin = await startServer(t);

  /* 'busy' is what a declined call is expected to arrive as, and it has to
     be indistinguishable from 'no-answer': a caller who can tell the two
     apart has learnt that somebody saw their number and chose not to pick
     up. So this asserts they are byte-for-byte identical, not merely that
     each says something. */
  const spoken = [];
  for (const DialStatus of ['no-answer', 'busy', 'failed', 'cancel', '']) {
    const { status, body } = await post(origin, '/plivo/dial-done', {
      CallUUID: `unanswered-${DialStatus || 'blank'}`,
      DialStatus,
    });
    assert.equal(status, 200);
    assert.ok(
      body.includes('unable to take your call'),
      `${DialStatus || '(blank)'} should still tell the caller, got: ${body}`,
    );
    spoken.push(body);
  }

  assert.equal(new Set(spoken).size, 1, 'the reason a call failed must not change what is said');
});

test('the announcement does not claim a reason it cannot know', async (t) => {
  const origin = await startServer(t);

  const { body } = await post(origin, '/plivo/dial-done', {
    CallUUID: 'declined-1',
    DialStatus: 'busy',
  });

  /* The old wording. One agent pressing Decline is not every agent being
     busy, and an empty desk is not either — it was a specific claim that
     was false in nearly every case that reached it. */
  assert.ok(!body.includes('agents are busy'), `must not blame busy agents, got: ${body}`);
});

test('an outbound call keeps its silent dial, so the agent never hears the customer line', async (t) => {
  const origin = await startServer(t);

  const { body } = await post(origin, '/plivo/outbound', {
    CallUUID: 'outbound-1',
    From: 'local-test-agent',
    To: '+919000000002',
  });

  /* redirect="false" keeps outbound on its own XML, which ends at </Dial>.
     dial-done still answers it, and still returns the announcement for a
     failed dial — Plivo discards that reply, and this asserts the flag that
     makes it discard it. */
  assert.match(body, /<Dial[^>]*redirect="false"/);
  const afterDial = body.slice(body.indexOf('</Dial>') + '</Dial>'.length);
  assert.ok(!afterDial.includes('<Speak'), 'nothing should follow an outbound dial either');
});
