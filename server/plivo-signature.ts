import { createHmac, timingSafeEqual } from 'node:crypto';
import { baseUrl, config } from './config.ts';

/**
 * A captured callback stays valid forever unless the nonce is remembered.
 * Plivo's signature has no timestamp, so this only stops a repeat while the
 * nonce is still in the map. The cap drops the oldest completed entry under
 * a flood. Pending entries are the callback that is still running; they are
 * not eligible to be dropped.
 *
 * The nonce is reserved only after the signature checks out, and it is kept
 * only after the handler finishes with a 2xx response. A failed attempt, or
 * anything that is not 2xx, is forgotten so Plivo's retry can run. A retry of
 * a success is answered with the original response — an answer callback's XML
 * included — and does not run the handler again. The reservation stays until
 * that work finishes, even if the original client disconnects.
 */
export const NONCE_TTL_MS = 24 * 60 * 60 * 1000;
const NONCE_LIMIT = 2000;
const seenNonces = new Map();

export function resetPlivoReplay() {
  seenNonces.clear();
}

/** Test hook: make one completed replay look expired without waiting for other traffic. */
export function expirePlivoReplay(nonce) {
  const entry = seenNonces.get(nonce);
  if (entry && entry.phase === 'done') entry.expires = 0;
}

function callbackIdentity(method, signedUrl) {
  return `${method} ${signedUrl}`;
}

function pruneCompleted(now = Date.now()) {
  const completed = [];
  for (const [key, entry] of seenNonces) {
    if (entry.phase !== 'done') continue;
    if (entry.expires <= now) {
      seenNonces.delete(key);
      continue;
    }
    completed.push(key);
  }
  while (completed.length > NONCE_LIMIT) {
    seenNonces.delete(completed.shift());
  }
}

function reserve(nonce, identity) {
  let existing = seenNonces.get(nonce);
  if (existing && existing.phase === 'done' && existing.expires <= Date.now()) {
    seenNonces.delete(nonce);
    existing = undefined;
  }
  if (existing) {
    if (existing.identity !== identity) return { action: 'reject' };
    if (existing.phase === 'done') return { action: 'replay', entry: existing };
    return { action: 'wait', entry: existing };
  }

  let finish;
  let failWait;
  const done = new Promise((resolve, reject) => {
    finish = resolve;
    failWait = reject;
  });
  // A failed callback with nobody waiting must not surface as unhandled.
  done.catch(() => {});
  const entry = {
    identity,
    phase: 'pending',
    done,
    finish,
    fail: failWait,
    status: 200,
    contentType: null,
    body: Buffer.alloc(0),
    failureStatus: 500,
    failureBody: Buffer.alloc(0),
  };
  seenNonces.set(nonce, entry);
  return { action: 'run', entry };
}

function headerValue(res) {
  const header = res.getHeader('content-type') || res.getHeader('Content-Type');
  return typeof header === 'string' ? header : null;
}

function replay(res, entry) {
  res.statusCode = entry.status;
  if (entry.contentType) res.setHeader('Content-Type', entry.contentType);
  res.end(entry.body);
}

function shareFailure(res, entry) {
  res.statusCode = entry.failureStatus || 500;
  if (entry.contentType) res.setHeader('Content-Type', entry.contentType);
  res.end(entry.failureBody || Buffer.alloc(0));
}

/**
 * Capture the handler's response and settle when the handler calls end().
 *
 * A disconnected client can destroy the socket before that end(). Node then
 * returns from the real end() without emitting finish, so the nonce must be
 * committed from the status and body the handler produced, not from the
 * socket. A 2xx is replayed. Anything else is forgotten so a retry can run.
 * A concurrent retry keeps waiting until this settlement.
 */
function capture(res, entry, nonce) {
  const chunks = [];
  let settled = false;
  const originalWrite = res.write.bind(res);
  const originalEnd = res.end.bind(res);

  const settleFailure = () => {
    if (settled) return;
    settled = true;
    entry.phase = 'failed';
    entry.failureStatus = res.statusCode >= 400 ? res.statusCode : 500;
    entry.failureBody = Buffer.concat(chunks);
    entry.contentType = headerValue(res);
    if (seenNonces.get(nonce) === entry) seenNonces.delete(nonce);
    entry.fail(new Error('callback failed'));
  };

  const settleSuccess = () => {
    if (settled) return;
    settled = true;
    entry.phase = 'done';
    entry.status = res.statusCode || 200;
    entry.body = Buffer.concat(chunks);
    entry.contentType = headerValue(res);
    entry.expires = Date.now() + NONCE_TTL_MS;
    pruneCompleted();
    entry.finish();
  };

  const remember = (chunk, encoding) => {
    if (chunk == null || typeof chunk === 'function') return;
    const encoded = typeof encoding === 'string' ? encoding : 'utf8';
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoded as BufferEncoding));
  };

  res.write = function write(chunk, encoding, callback) {
    remember(chunk, encoding);
    return originalWrite.apply(this, arguments);
  };

  res.end = function end(chunk, encoding, callback) {
    let body = chunk;
    let enc = encoding;
    if (typeof body === 'function') body = null;
    else if (typeof enc === 'function') enc = null;
    // Node writes an end() chunk through an internal function, not this.write.
    remember(body, enc);
    const status = res.statusCode || 200;
    if (status >= 200 && status < 300) settleSuccess();
    else settleFailure();
    try {
      return originalEnd.apply(this, arguments);
    } catch {
      // The socket is already gone. The nonce is settled from the handler result.
      return res;
    }
  };
}

export function verifyPlivoWebhook(req, res, next) {
  const nonce = req.get('X-Plivo-Signature-V3-Nonce');
  const signatures = [
    req.get('X-Plivo-Signature-V3'),
    req.get('X-Plivo-Signature-Ma-V3'),
  ].filter(Boolean).flatMap((header) => header.split(','));

  const deny = (status) => {
    const path = String(req.originalUrl || '').split('?')[0];
    console.warn(`[plivo] rejected ${req.method} ${path} ${status}`);
    return res.sendStatus(status);
  };

  if (!config.authToken || !nonce || !signatures.length) return deny(403);
  if (req.method !== 'GET' && req.method !== 'POST') return deny(405);

  const [pathname, rawQuery = ''] = req.originalUrl.split(/\?(.*)/s, 2);
  const query = new URLSearchParams(rawQuery);
  const queryNames = [...new Set(query.keys())].sort();
  if (queryNames.length !== [...query.keys()].length) return deny(400);
  const canonicalQuery = queryNames.map((name) => name + '=' + query.get(name)).join('&');
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return deny(400);
  }
  let signedUrl = baseUrl(req) + decodedPath;
  if (canonicalQuery) signedUrl += '?' + canonicalQuery;
  if (req.method === 'POST') {
    if (!req.is('application/x-www-form-urlencoded')) return deny(415);
    const fields = req.body;
    const names = Object.keys(fields).sort();
    if (names.some((name) => typeof fields[name] !== 'string')) return deny(400);
    if (names.length) {
      signedUrl += (canonicalQuery ? '.' : '?') + names.map((name) => name + fields[name]).join('');
    }
  }

  const expected = Buffer.from(
    createHmac('sha256', config.authToken).update(signedUrl + '.' + nonce).digest('base64'),
  );
  const valid = signatures.some((signature) => {
    const actual = Buffer.from(signature.trim());
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
  if (!valid) return deny(403);

  const reserved = reserve(nonce, callbackIdentity(req.method, signedUrl));
  if (reserved.action === 'reject') return deny(403);
  if (reserved.action === 'replay') {
    replay(res, reserved.entry);
    return;
  }
  if (reserved.action === 'wait') {
    return reserved.entry.done.then(
      () => replay(res, reserved.entry),
      () => shareFailure(res, reserved.entry),
    );
  }

  capture(res, reserved.entry, nonce);
  return next();
}
