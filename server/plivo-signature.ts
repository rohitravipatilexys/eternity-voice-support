import { createHmac, timingSafeEqual } from 'node:crypto';
import { baseUrl, config } from './config.ts';

/**
 * A captured callback stays valid forever unless the nonce is remembered.
 * Plivo's signature has no timestamp, so this only stops a repeat while the
 * nonce is still in the map. The cap drops the oldest entry under a flood.
 */
const NONCE_TTL_MS = 24 * 60 * 60 * 1000;
const NONCE_LIMIT = 2000;
const seenNonces = new Map();

function rememberNonce(nonce) {
  const now = Date.now();
  for (const [key, expires] of seenNonces) {
    if (expires <= now) seenNonces.delete(key);
  }
  if (seenNonces.has(nonce)) return false;
  if (seenNonces.size >= NONCE_LIMIT) {
    const oldest = seenNonces.keys().next().value;
    seenNonces.delete(oldest);
  }
  seenNonces.set(nonce, now + NONCE_TTL_MS);
  return true;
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
  if (!valid || !rememberNonce(nonce)) return deny(403);
  return next();
}
