import { listeningPort } from './listening-port.ts';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';

test('an unexpected DialStatus is stored as a supported terminal outcome', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-dial-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  Object.assign(process.env, {
    DATA_DIR: dir,
    PLIVO_AUTH_TOKEN: 'local-test-token',
    PUBLIC_URL: 'https://voice.example.test',
    ENDPOINT_USERNAME: 'local-test-agent',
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
  const origin = `http://127.0.0.1:${listeningPort(server)}`;

  const fields = { CallUUID: 'dial-timeout', DialStatus: 'timeout' };
  const nonce = 'dial-timeout-nonce';
  const fieldString = Object.keys(fields).sort().map((key) => key + fields[key]).join('');
  const message = `https://voice.example.test/plivo/dial-done?${fieldString}.${nonce}`;
  const signature = createHmac('sha256', 'local-test-token').update(message).digest('base64');
  const response = await fetch(`${origin}/plivo/dial-done`, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: {
      'X-Plivo-Signature-V3-Nonce': nonce,
      'X-Plivo-Signature-V3': signature,
    },
  });
  assert.equal(response.status, 200);
  const row = await getCall('dial-timeout');
  assert.equal(row.status, 'failed');
  assert.ok(row.endedAt);
});
