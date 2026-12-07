import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { config } from '../server/config.ts';
import { JsonSessionStore } from '../server/session-store.ts';

/** The store takes callbacks, as express-session calls it. */
function get(store, sid): Promise<any> {
  return new Promise((resolve, reject) =>
    store.get(sid, (err, sess) => (err ? reject(err) : resolve(sess))),
  );
}
function set(store, sid, sess): Promise<void> {
  return new Promise((resolve, reject) =>
    store.set(sid, sess, (err) => (err ? reject(err) : resolve())),
  );
}
function destroy(store, sid): Promise<void> {
  return new Promise((resolve, reject) =>
    store.destroy(sid, (err) => (err ? reject(err) : resolve())),
  );
}
function touch(store, sid, sess): Promise<void> {
  return new Promise((resolve, reject) =>
    store.touch(sid, sess, (err) => (err ? reject(err) : resolve())),
  );
}
function length(store): Promise<number> {
  return new Promise((resolve, reject) =>
    store.length((err, n) => (err ? reject(err) : resolve(n))),
  );
}

/** Points config at a throwaway file for the duration of one test. */
async function useTempStore(t) {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-sessions-'));
  const file = join(dir, 'sessions.json');
  const original = config.sessionsFile;
  (config as any).sessionsFile = file;
  t.after(async () => {
    (config as any).sessionsFile = original;
    await rm(dir, { recursive: true, force: true });
  });
  return file;
}

const inAnHour = () => ({ cookie: { maxAge: 60 * 60 * 1000 } });

test('a signed-in agent is still signed in after a restart', async (t) => {
  const file = await useTempStore(t);

  const before = new JsonSessionStore();
  await set(before, 'sid-1', { ...inAnHour(), agent: true, user: 'rohit' });
  await before.idle();

  // A restart is a brand new store reading the same file.
  const after = new JsonSessionStore();
  const revived = await get(after, 'sid-1');
  assert.equal(revived.agent, true);
  assert.equal(revived.user, 'rohit');

  const onDisk = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(onDisk['sid-1'].expires > Date.now());
});

test('signing out removes the session from disk, not just from memory', async (t) => {
  const file = await useTempStore(t);

  const store = new JsonSessionStore();
  await set(store, 'sid-1', inAnHour());
  await set(store, 'sid-2', inAnHour());
  await destroy(store, 'sid-1');
  await store.idle();

  const onDisk = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(Object.keys(onDisk), ['sid-2']);
  assert.equal(await get(new JsonSessionStore(), 'sid-1'), null);
});

test('an expired session is not revived by a restart', async (t) => {
  const file = await useTempStore(t);
  await writeFile(
    file,
    JSON.stringify({
      stale: { json: JSON.stringify({ agent: true }), expires: Date.now() - 1000 },
      fresh: { json: JSON.stringify({ agent: true }), expires: Date.now() + 60000 },
    }),
  );

  const store = new JsonSessionStore();
  assert.equal(await get(store, 'stale'), null);
  assert.ok(await get(store, 'fresh'));

  // The dead record is dropped the next time anything is written.
  await set(store, 'another', inAnHour());
  await store.idle();
  assert.deepEqual(Object.keys(JSON.parse(await readFile(file, 'utf8'))).sort(), [
    'another',
    'fresh',
  ]);
});

test('touch keeps memory current without writing on every request', async (t) => {
  const file = await useTempStore(t);

  const store = new JsonSessionStore();
  await set(store, 'sid-1', inAnHour());
  await store.idle();
  const firstWrite = JSON.parse(await readFile(file, 'utf8'))['sid-1'].expires;

  /* A request a moment later moves the expiry by milliseconds. Writing the
     file for that would mean one write per request, which is the cost this
     store exists to avoid. */
  await touch(store, 'sid-1', inAnHour());
  await store.idle();
  assert.equal(JSON.parse(await readFile(file, 'utf8'))['sid-1'].expires, firstWrite);

  // A touch that moves it well past the threshold does reach the file.
  await touch(store, 'sid-1', { cookie: { maxAge: 60 * 60 * 1000 + 10 * 60 * 1000 } });
  await store.idle();
  assert.ok(JSON.parse(await readFile(file, 'utf8'))['sid-1'].expires > firstWrite);
});

test('an unreadable session file is left unchanged and new logins stay in memory', async (t) => {
  const file = await useTempStore(t);
  const original = '{not json';
  await writeFile(file, original);

  const logged: string[] = [];
  const report = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(' '));
  };
  t.after(() => {
    console.error = report;
  });

  const store = new JsonSessionStore();
  await set(store, 'sid-1', { ...inAnHour(), user: 'ada' });
  assert.equal((await get(store, 'sid-1')).user, 'ada');
  await store.idle();
  assert.equal(await readFile(file, 'utf8'), original);
  assert.match(logged.join('\n'), /session writes are disabled until restart/);
});

test('a memory-only session store still drops expired sessions', async (t) => {
  const file = await useTempStore(t);
  const original = '{not json';
  await writeFile(file, original);
  const report = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = report;
  });

  const store = new JsonSessionStore();
  await set(store, 'old', { cookie: { expires: new Date(Date.now() - 5000).toISOString() } });
  await set(store, 'new', { ...inAnHour(), user: 'ada' });
  assert.equal(await length(store), 1);
  assert.equal((await get(store, 'new')).user, 'ada');
  assert.equal(await get(store, 'old'), null);
  await store.idle();
  assert.equal(await readFile(file, 'utf8'), original);
});

test('a corrupt record signs out one agent, not the whole desk', async (t) => {
  const file = await useTempStore(t);
  await writeFile(
    file,
    JSON.stringify({
      broken: { json: '{not json', expires: Date.now() + 60000 },
      intact: { json: JSON.stringify({ agent: true, user: 'rohit' }), expires: Date.now() + 60000 },
    }),
  );

  const store = new JsonSessionStore();
  assert.equal(await get(store, 'broken'), null);
  assert.equal((await get(store, 'intact')).user, 'rohit');
});
