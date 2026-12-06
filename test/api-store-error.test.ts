import { listeningPort } from './listening-port.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';
import session from 'express-session';

test('a corrupt phone book returns 500, stays intact, and the server keeps answering', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-api-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  Object.assign(process.env, {
    DATA_DIR: dir,
    SESSION_SECRET: 'test-secret',
    DASHBOARD_USER: 'agent',
    DASHBOARD_PASSWORD: 'agent-password-1',
    ADMIN_USER: 'admin',
    ADMIN_PASSWORD: 'admin-password-1',
    ENDPOINT_USERNAME: 'test-agent',
    ENDPOINT_PASSWORD: 'test-endpoint-secret',
  });

  const rejections = [];
  const onRejection = (error) => rejections.push(error);
  process.on('unhandledRejection', onRejection);
  t.after(() => process.off('unhandledRejection', onRejection));

  const { apiRouter } = await import('../server/routes/api.ts');
  const { ensureSeeded } = await import('../server/users.ts');
  const { config } = await import('../server/config.ts');
  await ensureSeeded();
  await writeFile(config.contactsFile, 'not json');

  const app = express();
  app.use(express.json());
  app.use(session({
    name: 'vsnode.sid',
    secret: 'test-secret',
    resave: false,
    saveUninitialized: false,
  }));
  app.use('/api', apiRouter);
  app.use((err, _req, res, _next) => {
    if (res.headersSent) return;
    res.status(500).json({ error: 'Server error.' });
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + listeningPort(server);

  const signIn = await fetch(origin + '/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'agent', password: 'agent-password-1' }),
  });
  assert.equal(signIn.status, 200);
  const setCookie = signIn.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';')[0];
  assert.ok(cookie);

  const contacts = await fetch(origin + '/api/contacts', { headers: { cookie } });
  assert.equal(contacts.status, 500);
  assert.deepEqual(await contacts.json(), { error: 'Server error.' });
  assert.equal(await readFile(config.contactsFile, 'utf8'), 'not json');

  const again = await fetch(origin + '/api/session', { headers: { cookie } });
  assert.equal(again.status, 200);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(rejections, []);
});
