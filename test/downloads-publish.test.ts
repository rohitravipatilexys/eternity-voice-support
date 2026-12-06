import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const dir = await mkdtemp(join(tmpdir(), 'eternity-zips-'));
process.env.DATA_DIR = dir;
const { build, sweep, claim } = await import('../server/downloads.ts');

const downloads = join(dir, 'downloads');
const from = new Date('2026-01-01T00:00:00.000Z');
const to = new Date('2026-01-02T23:59:59.999Z');

test.after(() => rm(dir, { recursive: true, force: true }));

test('a sweep during a build leaves the temporary file, and the link works only after publish', async () => {
  let during = null;
  const built = await build({
    from,
    to,
    owner: 'admin',
    includeRecordings: false,
    whileBuilding: async ({ id, tempFile }) => {
      await sweep();
      during = {
        temp: existsSync(tempFile),
        claimed: claim(id, 'admin'),
      };
    },
  });

  assert.equal(during.temp, true);
  assert.equal(during.claimed, null);
  assert.equal(claim(built.id, 'admin').filename, built.filename);
  assert.equal(existsSync(join(downloads, `${built.id}.zip`)), true);
  assert.equal(existsSync(join(downloads, `${built.id}.zip.partial`)), false);
  await sweep();
  assert.equal(existsSync(join(downloads, `${built.id}.zip`)), true);
});

test('a failed build removes its temporary file and does not publish a link', async () => {
  await assert.rejects(build({
    from,
    to,
    owner: 'admin',
    includeRecordings: false,
    whileBuilding: () => {
      throw new Error('recording fetch failed');
    },
  }), /recording fetch failed/);

  const names = existsSync(downloads) ? await readdir(downloads) : [];
  assert.equal(names.some((name) => name.endsWith('.zip.partial') || name.endsWith('.zip') && !name.includes('.')), false);
  assert.equal(names.filter((name) => name.endsWith('.zip.partial')).length, 0);
});

test('publication failure rolls back the registry and the temporary file', async () => {
  let id = '';
  await assert.rejects(build({
    from,
    to,
    owner: 'admin',
    includeRecordings: false,
    beforeRename: async ({ id: archiveId, tempFile }) => {
      id = archiveId;
      await rm(tempFile, { force: true });
    },
  }));
  assert.equal(claim(id, 'admin'), null);
  assert.equal(existsSync(join(downloads, `${id}.zip`)), false);
  assert.equal(existsSync(join(downloads, `${id}.zip.partial`)), false);
});

test('a temporary file left by a restart is removed, and an active build is not', async () => {
  const abandoned = join(downloads, 'abandoned.zip.partial');
  await writeFile(abandoned, 'partial');
  let kept = false;
  const built = build({
    from,
    to,
    owner: 'admin',
    includeRecordings: false,
    whileBuilding: async ({ tempFile }) => {
      await sweep();
      kept = existsSync(tempFile);
      assert.equal(existsSync(abandoned), false);
    },
  });
  await built;
  assert.equal(kept, true);
});
