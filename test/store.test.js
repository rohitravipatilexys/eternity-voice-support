import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('an existing history can grow past 200 calls and invalid data survives a failed update', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-calls-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.DATA_DIR = dir;
  const { listCalls, upsertCall } = await import('../server/store.ts');
  const file = join(dir, 'calls.json');
  const old = Object.fromEntries(Array.from({ length: 200 }, (_, index) => {
    const uuid = 'old-' + index;
    return [uuid, { uuid, startedAt: '2020-01-01T00:00:00Z' }];
  }));
  await writeFile(file, JSON.stringify(old));
  await upsertCall('new', { status: 'ringing' });
  const calls = await listCalls();
  assert.equal(calls.length, 201);
  assert.equal(calls[0].uuid, 'new');
  assert.ok(calls.some((call) => call.uuid === 'old-0'));
  const changed = await listCalls(Infinity, calls[0].updatedAt);
  assert.ok(changed.some((call) => call.uuid === 'new'));
  assert.equal(changed.some((call) => call.uuid === 'old-0'), false);
  await writeFile(file, 'invalid json');
  await assert.rejects(upsertCall('later', { status: 'ringing' }), SyntaxError);
  assert.equal(await readFile(file, 'utf8'), 'invalid json');
});
