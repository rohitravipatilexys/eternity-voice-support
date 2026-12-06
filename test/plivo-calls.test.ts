import { listeningPort } from './listening-port.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';

test('signed callbacks record an unanswered call and link a completed recording', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-webhooks-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  Object.assign(process.env, {
    DATA_DIR: dir,
    PLIVO_AUTH_TOKEN: 'local-test-token',
    PUBLIC_URL: 'https://voice.example.test',
    ENDPOINT_USERNAME: 'local-test-agent',
    RECORD_CALLS: 'true',
  });
  const { verifyPlivoWebhook } = await import('../server/plivo-signature.ts');
  const { plivoRouter } = await import('../server/routes/plivo.ts');
  const { getCall } = await import('../server/store.ts');
  const app = express();
  app.use(express.urlencoded({ extended: true }));
  app.use('/plivo', verifyPlivoWebhook, plivoRouter);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + listeningPort(server);
  let nonce = 0;

  async function callback(path, fields, signed = true) {
    const fieldString = Object.keys(fields).sort().map((key) => key + fields[key]).join('');
    const message = process.env.PUBLIC_URL + path + (path.includes('?') ? '.' : '?')
      + fieldString + '.' + ++nonce;
    const signature = createHmac('sha256', process.env.PLIVO_AUTH_TOKEN).update(message).digest('base64');
    return fetch(origin + path, {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: signed ? {
        'X-Plivo-Signature-V3-Nonce': String(nonce),
        'X-Plivo-Signature-V3': signature,
      } : {},
    });
  }

  const call = { From: '+911234567890', To: '+918031792130' };
  const denied = await callback('/plivo/answer', { ...call, CallUUID: 'unsigned' }, false);
  assert.equal(denied.status, 403);
  assert.equal(await getCall('unsigned'), null);

  const missed = await callback('/plivo/answer', { ...call, CallUUID: 'missed' });
  assert.equal(missed.status, 200);
  assert.match(await missed.text(), /<User>sip:local-test-agent@phone\.plivo\.com<\/User>/);
  assert.equal((await callback('/plivo/hangup', { CallUUID: 'missed' })).status, 200);
  assert.equal((await getCall('missed')).status, 'missed');

  const answered = await callback('/plivo/answer', { ...call, CallUUID: 'answered' });
  assert.match(await answered.text(), /startOnDialAnswer="true"/);
  assert.equal((await callback('/plivo/dial-events', { CallUUID: 'answered', Event: 'DialAnswer' })).status, 200);
  assert.equal((await callback('/plivo/hangup', { CallUUID: 'answered', Duration: '20' })).status, 200);
  const url = 'https://api.plivo.com/example-recording';
  assert.equal((await callback('/plivo/recording?uuid=answered', { RecordUrl: url })).status, 200);
  const record = await getCall('answered');
  assert.equal(record.status, 'completed');
  assert.equal(record.durationSec, 20);
  assert.equal(record.recordingUrl, url);
});
