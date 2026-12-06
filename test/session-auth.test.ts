import { listeningPort } from './listening-port.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';
import session from 'express-session';

test('session save failure, admin reset, and a self-service change', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-session-'));
  let flushLogs: () => Promise<unknown> = async () => {};
  t.after(async () => {
    await flushLogs();
    await rm(dir, { recursive: true, force: true });
  });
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

  const Session = session.Session;
  const originalSave = Session.prototype.save;
  let failSaves = 0;
  Session.prototype.save = function save(callback) {
    if (failSaves > 0) {
      failSaves -= 1;
      callback(new Error('save failed'));
      return this;
    }
    return originalSave.apply(this, arguments);
  };
  t.after(() => { Session.prototype.save = originalSave; });

  const { apiRouter } = await import('../server/routes/api.ts');
  const { ensureSeeded } = await import('../server/users.ts');
  const { listLogins, whenLoginLogIdle } = await import('../server/logs.ts');
  flushLogs = whenLoginLogIdle;
  await ensureSeeded();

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
  const origin = `http://127.0.0.1:${listeningPort(server)}`;

  function cookieFrom(res) {
    const lines = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie') || ''];
    const sid = lines.find((line) => line && line.startsWith('vsnode.sid='));
    return sid ? sid.split(';')[0] : '';
  }

  async function signIn(username, password) {
    const res = await fetch(`${origin}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    return { res, cookie: cookieFrom(res) };
  }

  failSaves = 1;
  const failed = await signIn('agent', 'agent-password-1');
  assert.equal(failed.res.status, 500);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal((await listLogins()).some((entry) => entry.event === 'Login'), false);
  if (failed.cookie) {
    const stillOut = await fetch(`${origin}/api/calls`, { headers: { cookie: failed.cookie } });
    assert.equal(stillOut.status, 401);
  }

  const agentA = await signIn('agent', 'agent-password-1');
  const agentB = await signIn('agent', 'agent-password-1');
  const admin = await signIn('admin', 'admin-password-1');
  assert.equal(agentA.res.status, 200);
  assert.equal(agentB.res.status, 200);
  assert.equal(admin.res.status, 200);

  const changed = await fetch(`${origin}/api/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: agentA.cookie },
    body: JSON.stringify({ current: 'agent-password-1', next: 'replacement-pass' }),
  });
  assert.equal(changed.status, 200);
  const kept = await fetch(`${origin}/api/calls`, { headers: { cookie: agentA.cookie } });
  const other = await fetch(`${origin}/api/calls`, { headers: { cookie: agentB.cookie } });
  assert.equal(kept.status, 200);
  assert.equal(other.status, 401);

  const users = await fetch(`${origin}/api/users`, { headers: { cookie: admin.cookie } });
  assert.equal(users.status, 200);
  const agentUser = (await users.json()).users.find((user) => user.username === 'agent');
  const reset = await fetch(`${origin}/api/users/${agentUser.id}/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: admin.cookie },
    body: JSON.stringify({ next: 'reset-password-9' }),
  });
  assert.equal(reset.status, 200);
  const revoked = await fetch(`${origin}/api/calls`, { headers: { cookie: agentA.cookie } });
  const adminStill = await fetch(`${origin}/api/users`, { headers: { cookie: admin.cookie } });
  assert.equal(revoked.status, 401);
  assert.equal(adminStill.status, 200);

  const renewed = await signIn('agent', 'reset-password-9');
  assert.equal(renewed.res.status, 200);
  const changesBefore = (await listLogins()).filter((entry) => entry.event === 'Password changed').length;
  failSaves = 1;
  const renewalFailed = await fetch(`${origin}/api/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: renewed.cookie },
    body: JSON.stringify({ current: 'reset-password-9', next: 'after-failed-save' }),
  });
  assert.equal(renewalFailed.status, 500);
  assert.equal(
    (await renewalFailed.json()).error,
    'Your password was changed. Sign in again with the new password.',
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  const changesAfter = (await listLogins()).filter((entry) => entry.event === 'Password changed').length;
  assert.equal(changesAfter, changesBefore + 1);
  const oldSession = await fetch(`${origin}/api/calls`, { headers: { cookie: renewed.cookie } });
  assert.equal(oldSession.status, 401);
  const signedInAgain = await signIn('agent', 'after-failed-save');
  assert.equal(signedInAgain.res.status, 200);
  const oldPassword = await signIn('agent', 'reset-password-9');
  assert.equal(oldPassword.res.status, 401);
});
