/**
 * Fetching a recording from Plivo, and holding on to it briefly.
 *
 * This lived inside the /api/recording route until the Downloads page needed
 * the same bytes. Two copies of "authenticate to Plivo, check the host, pull
 * the file" is one copy too many — especially the host check, which is the
 * only thing standing between a webhook-supplied URL and this server fetching
 * whatever address it names.
 */
import fs from 'node:fs/promises';
import { config } from './config.ts';

/**
 * The last few recordings fetched, kept in memory.
 *
 * Seeking is what made this necessary: a scrub of the player's bar is several
 * Range requests in a second, and without a cache each one would pull the
 * whole file from Plivo again — fine for the 110KB of a half-minute call,
 * minutes of waiting for an hour-long one. Building a ZIP benefits for the
 * same reason when a range is downloaded twice.
 *
 * Bounded by total bytes rather than entry count, because the entries differ
 * by three orders of magnitude. Oldest out first; nothing is written to disk,
 * so a restart simply refetches.
 */
const MAX_CACHE_BYTES = 64 * 1024 * 1024;
const cache = new Map();
let cacheBytes = 0;

function cacheGet(uuid) {
  const hit = cache.get(uuid);
  if (!hit) return null;
  // Refresh its place in the insertion order, which is the eviction order.
  cache.delete(uuid);
  cache.set(uuid, hit);
  return hit;
}

function cachePut(uuid, entry) {
  if (entry.body.length > MAX_CACHE_BYTES) return;
  if (cache.has(uuid)) cacheBytes -= cache.get(uuid).body.length;
  cache.set(uuid, entry);
  cacheBytes += entry.body.length;

  for (const [key, value] of cache) {
    if (cacheBytes <= MAX_CACHE_BYTES) break;
    cache.delete(key);
    cacheBytes -= value.body.length;
  }
}

/**
 * Seeded rows point at media.plivo.com addresses that do not exist. Without
 * account credentials those rows play the bundled tone. A configured account
 * keeps the Plivo path, including a demo- id left over from a seed.
 */
export function usesDemoRecording(call) {
  return Boolean(call)
    && (!config.authId || !config.authToken)
    && String(call.uuid || '').startsWith('demo-');
}

/** mp3 for the bundled demo tone. Otherwise mp3 unless the account is set to wav. */
export function recordingExtension(call) {
  if (usesDemoRecording(call)) return 'mp3';
  return String(config.recordingFormat || 'mp3').toLowerCase() === 'wav' ? 'wav' : 'mp3';
}

/** Name on the single-call response. The archive uses its own folder and stamp. */
export function recordingResponseName(call) {
  const safeName = String(call && call.uuid || '').replace(/[^A-Za-z0-9_-]/g, '');
  return `call-${safeName}.${recordingExtension(call)}`;
}

/**
 * The bytes of one call's recording.
 *
 * Returns { body, type } or throws an Error carrying .status, so a route can
 * turn it straight into a response and the ZIP builder can skip the file and
 * carry on.
 */
interface RecordingError extends Error {
  status?: number;
  detail?: string;
}

export async function fetchRecording(call) {
  if (!call || !call.recordingUrl) {
    const err: RecordingError = new Error('No recording for that call.');
    err.status = 404;
    throw err;
  }

  const cached = cacheGet(call.uuid);
  if (cached) return cached;

  if (usesDemoRecording(call)) {
    try {
      const body = await fs.readFile(config.sampleRecordingFile);
      const entry = { body, type: 'audio/mpeg' };
      cachePut(call.uuid, entry);
      return entry;
    } catch (cause) {
      const err: RecordingError = new Error('The demo sample could not be loaded.');
      err.status = 500;
      err.detail = cause && cause.message ? cause.message : null;
      throw err;
    }
  }

  if (!config.authId || !config.authToken) {
    const err: RecordingError = new Error('Plivo auth_id / auth_token are not configured.');
    err.status = 500;
    throw err;
  }

  /* The stored URL arrived in a webhook, so treat it as untrusted input
     rather than fetching whatever host it happens to name. */
  let host;
  try {
    host = new URL(String(call.recordingUrl)).hostname;
  } catch {
    const err: RecordingError = new Error('Stored recording URL is not a valid URL.');
    err.status = 400;
    throw err;
  }
  if (!/(^|\.)plivo\.com$/i.test(host)) {
    const err: RecordingError = new Error('Recording URL is not a Plivo address.');
    err.status = 400;
    throw err;
  }

  const auth = Buffer.from(`${config.authId}:${config.authToken}`).toString('base64');

  let upstream;
  try {
    upstream = await fetch(call.recordingUrl, {
      headers: { Authorization: `Basic ${auth}` },
      redirect: 'follow',
      signal: AbortSignal.timeout(60000),
    });
  } catch (cause) {
    const err: RecordingError = new Error('Could not fetch the recording from Plivo.');
    err.status = 502;
    err.detail = cause && cause.message ? cause.message : null;
    throw err;
  }

  if (!upstream.ok) {
    const err: RecordingError = new Error('Could not fetch the recording from Plivo.');
    err.status = 502;
    err.detail = `Plivo answered ${upstream.status}`;
    throw err;
  }

  const type =
    upstream.headers.get('content-type') ||
    (recordingExtension(call) === 'wav' ? 'audio/wav' : 'audio/mpeg');
  const body = Buffer.from(await upstream.arrayBuffer());

  const entry = { body, type };
  cachePut(call.uuid, entry);
  return entry;
}

/**
 * Answer one byte range out of a buffer.
 *
 * Only the single-range form is handled — "bytes=0-", "bytes=500-999",
 * "bytes=-200". Multipart ranges are legal HTTP and no media element has ever
 * asked for one, so an unparseable header falls through to the whole file
 * rather than erroring, which is what a client that cannot do ranges expects
 * anyway.
 */
export function sendRange(req, res, body) {
  res.set('Accept-Ranges', 'bytes');

  const header = String(req.headers.range || '').trim();
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  const total = body.length;

  if (!match || (match[1] === '' && match[2] === '')) {
    res.set('Content-Length', String(total));
    return res.send(body);
  }

  let start;
  let end;
  if (match[1] === '') {
    // A suffix range: the last N bytes.
    const n = Number(match[2]);
    start = Math.max(0, total - n);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? total - 1 : Math.min(Number(match[2]), total - 1);
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
    res.set('Content-Range', `bytes */${total}`);
    return res.status(416).end();
  }

  const slice = body.subarray(start, end + 1);
  res.status(206);
  res.set('Content-Range', `bytes ${start}-${end}/${total}`);
  res.set('Content-Length', String(slice.length));
  return res.send(slice);
}
