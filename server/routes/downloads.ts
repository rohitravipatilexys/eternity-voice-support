import fs from 'node:fs';
import type { DownloadArchive, DownloadEstimate } from '../../shared/contracts.ts';
import { listCalls } from '../store.ts';
import {
  parseRange,
  estimate as estimateRange,
  freeBytes,
  build as buildArchive,
  claim,
  archiveName,
  TTL_MS,
} from '../downloads.ts';
import { callsToCsv } from '../call-list.ts';
import { createApiRouter } from './api-router.ts';
import { requireAdmin } from './session-guards.ts';

export const downloadsRouter = createApiRouter();

downloadsRouter.post('/downloads/estimate', requireAdmin, async (req, res) => {
  const range = parseRange(req.body && req.body.from, req.body && req.body.to);
  if (range.error) return res.status(400).json({ error: range.error });

  const counts = await estimateRange(range.from, range.to);
  const free = await freeBytes();

  /* Headroom, not a precise fit: the estimate is derived from durations, the
     archive is written beside whatever else the disk is doing, and a build
     that fills the last block helps nobody. */
  const needed = counts.bytes * 1.5;
  const tight = free !== null && free < needed;

  res.json({
    ...counts,
    free,
    enoughSpace: !tight,
    error: tight ? 'Not enough disk space to create a ZIP. Ask the administrator.' : null,
  } satisfies DownloadEstimate);
});

downloadsRouter.post('/downloads', requireAdmin, async (req, res) => {
  const range = parseRange(req.body && req.body.from, req.body && req.body.to);
  if (range.error) return res.status(400).json({ error: range.error });

  const counts = await estimateRange(range.from, range.to);
  if (counts.calls === 0) {
    return res.status(400).json({ error: 'There are no calls in that range.' });
  }

  const free = await freeBytes();
  if (free !== null && free < counts.bytes * 1.5) {
    return res.status(507).json({
      error: 'Not enough disk space to create a ZIP. Ask the administrator.',
    });
  }

  try {
    const built = await buildArchive({
      from: range.from,
      to: range.to,
      owner: req.session.user,
      includeRecordings: req.body ? req.body.includeRecordings !== false : true,
    });
    res.json({ ...built, ttlMinutes: Math.round(TTL_MS / 60000) } satisfies DownloadArchive);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not build the archive.' });
  }
});

downloadsRouter.get('/downloads/calls.csv', requireAdmin, async (req, res) => {
  const range = parseRange(req.query.from, req.query.to);
  if (range.error) return res.status(400).json({ error: range.error });

  const calls = (await listCalls()).filter((call) => {
    const at = new Date(String(call.startedAt || ''));
    return !Number.isNaN(at.getTime()) && at >= range.from && at <= range.to;
  });

  const name = archiveName(range.from, range.to).replace(/\.zip$/, '.csv');
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${name}"`);
  res.set('Cache-Control', 'private, no-store');
  res.send(await callsToCsv(calls));
});

/**
 * Hand back a built archive.
 *
 * claim() answers the same way for "not yours", "expired" and "never
 * existed" — a different message for each would tell a caller which ids are
 * real. The file is streamed rather than read: it can be gigabytes.
 */
downloadsRouter.get('/downloads/:id', requireAdmin, (req, res) => {
  const entry = claim(req.params.id, req.session.user);
  if (!entry) {
    return res.status(404).json({ error: 'That download has expired or is not yours.' });
  }

  res.set('Content-Type', 'application/zip');
  res.set('Content-Disposition', `attachment; filename="${entry.filename}"`);
  res.set('Content-Length', String(entry.bytes));
  res.set('Cache-Control', 'private, no-store');
  fs.createReadStream(entry.file).pipe(res);
});
