import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { jsonFile } from '../server/json-file.ts';

test('a missing store starts empty and a corrupt file is not overwritten', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'eternity-json-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'store.json');
  const store = jsonFile(() => file);

  await store.mutate((data) => {
    data.kept = { id: 'kept' };
    return data;
  });
  assert.equal(JSON.parse(await readFile(file, 'utf8')).kept.id, 'kept');

  await writeFile(file, 'not json');
  await assert.rejects(store.mutate((data) => data), SyntaxError);
  assert.equal(await readFile(file, 'utf8'), 'not json');
});
