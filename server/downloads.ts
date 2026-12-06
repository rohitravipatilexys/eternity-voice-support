/**
 * The Downloads page: a date range in, a ZIP of recordings and a call list
 * out, deleted an hour later.
 *
 * Three rules from the requirements shape all of this. A range is a month at
 * most. The size is shown before anything is built. And the file lives for an
 * hour and then goes — which is why the registry below is in memory: a
 * restart loses the links, and the sweep on boot removes the files they
 * pointed at, so there is never a ZIP on disk that nothing can reach.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.ts';
import { listCalls } from './store.ts';
import { fetchRecording } from './recordings.ts';
import { callsToCsv, recordingFileName } from './call-list.ts';
import { ZipWriter } from './zip.ts';

/** How long a built archive stays downloadable. */
export const TTL_MS = 60 * 60 * 1000;

/**
 * Bytes per second of recording, measured off this account: a 28-second call
 * came to 113,184 bytes, which is 4,042 — Plivo's mono MP3 at about 32kbps.
 * Only ever used for the "about 742 MB" estimate shown before building.
 */
const BYTES_PER_SECOND = 4042;

/** id -> { owner, file, filename, bytes, expiresAt } */
const archives = new Map();

/** Temp files a build still has open. The sweep skips these and only these. */
const activeTemps = new Set();

/** Not a .zip, so the orphan-zip pass cannot treat an in-progress export as litter. */
export const ARCHIVE_PARTIAL_SUFFIX = '.zip.partial';

function downloadsDir() {
  return path.join(path.dirname(config.dataFile), 'downloads');
}

/* ------------------------------------------------------------- range */

/**
 * Validate a range, and say why in words if it fails.
 *
 * "One month" is a CALENDAR month, not 30 or 31 days. Both ends are
 * inclusive, so the longest allowed range runs from a date to the day before
 * the same date next month: 1 Nov to 30 Nov, 1 Feb to 28 Feb. Counting days
 * instead would refuse the whole of January and allow a day too many in
 * February, and "the whole of last month" is the range people actually ask
 * for.
 */
export function parseRange(fromText, toText) {
  const from = new Date(`${String(fromText || '').slice(0, 10)}T00:00:00.000Z`);
  const to = new Date(`${String(toText || '').slice(0, 10)}T23:59:59.999Z`);

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return { error: 'Choose a start and an end date.' };
  }
  if (to < from) {
    return { error: 'The end date is before the start date.' };
  }

  const limit = new Date(from);
  limit.setUTCMonth(limit.getUTCMonth() + 1);
  limit.setUTCHours(23, 59, 59, 999);
  // The same day next month is still a month; the day after is not.
  limit.setUTCDate(limit.getUTCDate() - 1);

  if (to > limit) {
    /* '01 Oct 2026', not '2026-10-01': the sentence is read by a person, and
       it is the only place on the page that says which dates were refused. */
    const show = (d) =>
      d.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    return {
      error: `The date range ${show(from)} to ${show(to)} is longer than one month. Choose a shorter range.`,
    };
  }

  return { from, to };
}

function inRange(call, from, to) {
  const at = new Date(String(call.startedAt || ''));
  if (Number.isNaN(at.getTime())) return false;
  return at >= from && at <= to;
}

/* ---------------------------------------------------------- estimate */

/** What the range holds, and roughly how big a ZIP of it would be. */
export async function estimate(from, to) {
  const calls = (await listCalls()).filter((call) => inRange(call, from, to));
  const recorded = calls.filter((call) => call.recordingUrl);

  const seconds = recorded.reduce((total, call) => {
    const length = Number(call.recordingSeconds || call.durationSec || 0);
    return total + (Number.isFinite(length) && length > 0 ? length : 30);
  }, 0);

  return {
    calls: calls.length,
    recordings: recorded.length,
    bytes: Math.round(seconds * BYTES_PER_SECOND),
  };
}

/**
 * Free space where the archives are written.
 *
 * Returns null when the platform will not say, and the caller treats that as
 * "carry on" — refusing to build because the check itself is unavailable
 * would be worse than the problem it guards against.
 */
export async function freeBytes() {
  try {
    const dir = downloadsDir();
    await fsp.mkdir(dir, { recursive: true });
    const stats = await fsp.statfs(dir);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------- build */

/** A name that says what is in it: calls_2026-11-01_to_2026-11-26.zip */
export function archiveName(from, to) {
  return `calls_${from.toISOString().slice(0, 10)}_to_${to.toISOString().slice(0, 10)}.zip`;
}

/**
 * Build the archive.
 *
 * The recordings go in first and the call list last, because the list carries
 * a SHA-256 for every file beside it and those are only known once the bytes
 * have been read. It also means a reader can check what they were given: hash
 * the file in the ZIP, compare it to the row.
 *
 * A recording that cannot be fetched does not fail the archive. One expired
 * Plivo URL in a month of calls should not cost the other two hundred, so the
 * failures are collected and handed back to be shown.
 */
export async function build({
  from,
  to,
  owner,
  includeRecordings = true,
  whileBuilding = undefined,
  beforeRename = undefined,
}) {
  const dir = downloadsDir();
  await fsp.mkdir(dir, { recursive: true });

  const id = crypto.randomUUID();
  const filename = archiveName(from, to);
  const temp = path.join(dir, `${id}${ARCHIVE_PARTIAL_SUFFIX}`);
  const file = path.join(dir, `${id}.zip`);

  const calls = (await listCalls()).filter((call) => inRange(call, from, to));
  const zip = new ZipWriter(temp);
  const failures = [];
  let added = 0;

  const hashes = new Map();
  activeTemps.add(temp);

  try {
    if (zip.stream.pending) await once(zip.stream, 'ready');
    if (whileBuilding) await whileBuilding({ id, tempFile: temp, finalFile: file });

    if (includeRecordings) {
      for (const call of calls) {
        if (!call.recordingUrl) continue;
        try {
          const { body } = await fetchRecording(call);
          /* Named by date and call id: the date makes a folder of them
             readable in order, and the id is what ties a file back to a row
             in the CSV. ASCII only — Windows' own unzip ignores the UTF-8
             flag and mangles anything else. */
          await zip.addFile(recordingFileName(call), body);
          hashes.set(call.uuid, crypto.createHash('sha256').update(body).digest('hex'));
          added += 1;
        } catch (err) {
          failures.push({ uuid: call.uuid, reason: err.message || 'could not be fetched' });
        }
      }
    }

    await zip.addFile('calls.csv', await callsToCsv(calls, hashes));

    const { bytes } = await zip.close();
    const expiresAt = new Date(Date.now() + TTL_MS).toISOString();
    const published = await publishArchive({
      id, owner, file, filename, bytes, expiresAt, temp, beforeRename,
    });
    return { ...published, recordings: added, failures };
  } catch (err) {
    zip.destroy();
    archives.delete(id);
    await removeFile(temp);
    throw err;
  } finally {
    activeTemps.delete(temp);
  }
}

/**
 * Register the finished archive, then rename it into the .zip name the sweep
 * knows about. The download id is only useful once that rename has landed.
 */
async function publishArchive({ id, owner, file, filename, bytes, expiresAt, temp, beforeRename }) {
  archives.set(id, { owner, file, filename, bytes, expiresAt });
  try {
    if (beforeRename) await beforeRename({ id, tempFile: temp, finalFile: file });
    await fsp.rename(temp, file);
  } catch (err) {
    archives.delete(id);
    await removeFile(temp);
    throw err;
  }
  return { id, filename, bytes, expiresAt };
}

async function removeFile(file) {
  await fsp.rm(file, { force: true }).catch(() => {});
}

/* -------------------------------------------------------- fetch back */

/**
 * The archive behind a link, if it is this person's and still alive.
 *
 * One answer for "not yours", "expired" and "never existed": a different
 * message for each would tell a caller which ids are real.
 */
export function claim(id, owner) {
  const entry = archives.get(String(id || ''));
  if (!entry) return null;
  if (entry.owner !== owner) return null;
  if (new Date(entry.expiresAt).getTime() <= Date.now()) return null;
  if (!fs.existsSync(entry.file)) return null;
  return entry;
}

/* ----------------------------------------------------------- sweeping */

/** Delete what has expired. Called on a timer and on the way up. */
export async function sweep() {
  const now = Date.now();
  let removed = 0;

  for (const [id, entry] of archives) {
    if (new Date(entry.expiresAt).getTime() > now) continue;
    archives.delete(id);
    await fsp.rm(entry.file, { force: true }).catch(() => {});
    removed += 1;
  }

  /* Anything on disk that no live link points at. On a normal run that is
     nothing; after a restart it is every archive built before it, because
     the registry does not survive and an unreachable file is just litter. */
  const dir = downloadsDir();
  let names = [];
  try {
    names = await fsp.readdir(dir);
  } catch {
    return removed;
  }

  const live = new Set([...archives.values()].map((entry) => path.basename(entry.file)));
  for (const name of names) {
    const full = path.join(dir, name);
    if (activeTemps.has(full)) continue;
    const partial = name.endsWith(ARCHIVE_PARTIAL_SUFFIX);
    const orphanZip = name.endsWith('.zip') && !live.has(name);
    if (!partial && !orphanZip) continue;
    await fsp.rm(full, { force: true }).catch(() => {});
    removed += 1;
  }

  return removed;
}

/** Sweep now, then every five minutes. */
export function startSweeping() {
  sweep().catch(() => {});
  const timer = setInterval(() => {
    sweep().catch(() => {});
  }, 5 * 60 * 1000);
  // Never hold the process open for a housekeeping timer.
  if (timer.unref) timer.unref();
  return timer;
}
