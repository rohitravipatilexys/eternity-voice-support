/**
 * The accounts, with passwords people can actually change.
 *
 * Until now the two logins lived in config.ts as plain text, which meant a
 * password could only be changed by editing a file on the server and
 * restarting it. This replaces that with a store: one record per account,
 * each holding a salted scrypt hash and nothing that can be read back into a
 * password.
 *
 * config.ts is still where the accounts START. On an empty store this seeds
 * itself from DASHBOARD_* and ADMIN_*, so an existing install keeps working
 * with the credentials it already had. After that the store is the authority
 * and editing .env changes nothing — which is the point, and is why
 * deleting data/users.json is the documented way back to the config values.
 */
import crypto from 'node:crypto';
import { config } from './config.ts';
import type { Role, UserSummary } from '../shared/contracts.ts';
import { jsonFile } from './json-file.ts';

interface StoredUser {
  id: string;
  username: string;
  role: Role;
  hash: string;
  createdAt: string;
  passwordChangedAt: string;
  passwordSetBy: string;
  lastLoginAt: string | null;
  failedAttempts: number;
  lockedUntil: string | null;
}

const store = jsonFile<StoredUser>(() => config.usersFile);

/**
 * scrypt, from Node's own crypto — no dependency, and the one password hash
 * in the standard library that is deliberately expensive.
 *
 * N=16384 costs roughly 100ms and 16MB per attempt on this machine. That is
 * unnoticeable once per sign-in and ruinous for anyone trying millions.
 * The parameters are stored with each hash so they can be raised later
 * without invalidating the passwords already set.
 */
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

/** Short enough to be typed, long enough that length does the work. */
export const MIN_LENGTH = 10;

/** Failures before the account stops answering, and for how long. */
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

function now() {
  return new Date().toISOString();
}

/* ------------------------------------------------------------ hashing */

function scrypt(password, salt, params) {
  return new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      params.keylen,
      { N: params.N, r: params.r, p: params.p },
      (err, derived) => (err ? reject(err) : resolve(derived)),
    );
  });
}

/**
 * "scrypt$N$r$p$salt$hash".
 *
 * One self-describing string rather than five columns: it moves between
 * stores as a unit, and a record can never end up with a hash whose
 * parameters have gone missing.
 */
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(String(password), salt, SCRYPT);
  return [
    'scrypt',
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString('hex'),
    derived.toString('hex'),
  ].join('$');
}

/** Constant-time, and false rather than a throw on anything malformed. */
export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const [, N, r, p, saltHex, hashHex] = parts;
  let expected;
  let actual;
  try {
    expected = Buffer.from(hashHex, 'hex');
    actual = await scrypt(String(password), Buffer.from(saltHex, 'hex'), {
      N: Number(N),
      r: Number(r),
      p: Number(p),
      keylen: expected.length,
    });
  } catch {
    return false;
  }

  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/* ----------------------------------------------------------- strength */

/**
 * Length, and two things length alone does not catch.
 *
 * No "one capital, one digit, one symbol" rule. Those push people towards
 * Password1! — twelve characters of nothing — and the requirement they
 * satisfy is a checkbox rather than a threat. Ten characters that are not the
 * username and not one of the handful everybody tries is a better floor.
 */
const OBVIOUS = new Set([
  'password', 'password1', 'password123', '1234567890', '12345678901',
  'qwertyuiop', 'letmein123', 'changeme12', 'admin12345', 'welcome123',
]);

export function checkStrength(password, username = '') {
  const value = String(password || '');
  const errors = [];

  if (value.length < MIN_LENGTH) {
    errors.push(`The password must be at least ${MIN_LENGTH} characters.`);
  }
  if (value.length > 200) {
    errors.push('That password is longer than 200 characters.');
  }
  if (value.trim() === '') {
    errors.push('The password cannot be blank.');
  }
  if (username && value.toLowerCase().includes(String(username).toLowerCase())) {
    errors.push('The password cannot contain the username.');
  }
  if (OBVIOUS.has(value.toLowerCase())) {
    errors.push('That password is one of the first anybody would try.');
  }

  return errors;
}

/* -------------------------------------------------------------- seed */

/**
 * Create any configured account that is not on file yet.
 *
 * Per username, not "only when the store is empty". The all-or-nothing
 * version had a trap in it: an install that started with only the agent
 * account could never gain an admin, because adding ADMIN_PASSWORD to .env
 * left a store that was no longer empty and so was never looked at again.
 *
 * Still safe on every boot. An account that already exists is left alone
 * whatever .env now says, so a password changed in the app is never quietly
 * reverted.
 */
export async function ensureSeeded() {
  const candidates: { role: Role; username: string; password: string }[] = [
    {
      role: 'dealer',
      username: String(config.dashboardUser || '').trim(),
      password: String(config.dashboardPassword || ''),
    },
    {
      role: 'admin',
      username: String(config.adminUser || '').trim(),
      password: String(config.adminPassword || ''),
    },
  ];
  const seeds = candidates.filter((s) => s.username !== '' && s.password !== '');

  if (seeds.length === 0) return { seeded: [] };

  // Hash outside the mutation: scrypt is slow and the write queue should not
  // be held open for it.
  const prepared = [];
  for (const seed of seeds) {
    prepared.push({ ...seed, hash: await hashPassword(seed.password) });
  }

  const seeded = [];
  await store.mutate((all) => {
    const taken = new Set(Object.values(all).map((u) => String(u.username).toLowerCase()));

    for (const seed of prepared) {
      if (taken.has(seed.username.toLowerCase())) continue;
      const id = crypto.randomUUID();
      all[id] = {
        id,
        username: seed.username,
        role: seed.role,
        hash: seed.hash,
        createdAt: now(),
        passwordChangedAt: now(),
        passwordSetBy: 'server configuration',
        lastLoginAt: null,
        failedAttempts: 0,
        lockedUntil: null,
      };
      seeded.push(seed.username);
    }
    return all;
  });

  return { seeded };
}

/* ------------------------------------------------------------- reads */

/** Never the hash. Everything here is safe to put on a screen. */
export function publicUser(user: StoredUser | null): UserSummary | null {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    createdAt: user.createdAt || null,
    lastLoginAt: user.lastLoginAt || null,
    passwordChangedAt: user.passwordChangedAt || null,
    passwordSetBy: user.passwordSetBy || '',
    locked: isLocked(user),
    lockedUntil: isLocked(user) ? user.lockedUntil : null,
  };
}

function isLocked(user) {
  if (!user || !user.lockedUntil) return false;
  return new Date(user.lockedUntil).getTime() > Date.now();
}

export async function listUsers() {
  const all = await store.read();
  return Object.values(all)
    .sort((a, b) => String(a.role).localeCompare(String(b.role)) || String(a.username).localeCompare(String(b.username)))
    .map(publicUser);
}

export async function getUser(id) {
  const all = await store.read();
  return all[id] || null;
}

async function findByUsername(username) {
  const wanted = String(username || '').trim().toLowerCase();
  if (wanted === '') return null;
  const all = await store.read();
  return Object.values(all).find((u) => String(u.username).toLowerCase() === wanted) || null;
}

/* ---------------------------------------------------- authentication */

/**
 * Check a name and password.
 *
 * Returns a reason rather than a bare boolean so the caller can log what
 * happened — but every failure must look identical to the person at the
 * keyboard, lockout included. Telling them "this account is locked" confirms
 * the account exists, which is the one thing a guesser wants to know.
 *
 * An unknown username still pays for a hash. Without that, a wrong name
 * returns in microseconds and a right one takes 100ms, and the difference
 * enumerates the accounts.
 */
export async function authenticate(username, password) {
  const user = await findByUsername(username);

  if (!user) {
    await verifyPassword(String(password), await hashPassword('decoy-for-constant-time'));
    return { ok: false, reason: 'unknown', user: null };
  }

  if (isLocked(user)) {
    return { ok: false, reason: 'locked', user };
  }

  const ok = await verifyPassword(String(password), user.hash);

  await store.mutate((all) => {
    const row = all[user.id];
    if (!row) return all;

    if (ok) {
      row.failedAttempts = 0;
      row.lockedUntil = null;
      row.lastLoginAt = now();
    } else {
      row.failedAttempts = Number(row.failedAttempts || 0) + 1;
      if (row.failedAttempts >= MAX_FAILURES) {
        row.lockedUntil = new Date(Date.now() + LOCK_MS).toISOString();
      }
    }
    return all;
  });

  return { ok, reason: ok ? 'ok' : 'wrong-password', user };
}

/* -------------------------------------------------------------- writes */

/**
 * Set a password.
 *
 * `by` is who did it — the account holder, or an admin resetting it. The
 * Users screen shows that, because "changed by the administrator six weeks
 * ago" and "changed by the user this morning" are different facts.
 *
 * A reset also clears a lockout, which is what the requirements ask for: an
 * agent locked out at 09:00 should not be waiting until 09:15 once somebody
 * has given them a new password.
 */
export async function setPassword(id, password, by) {
  const user = await getUser(id);
  if (!user) return { errors: ['No such user.'], missing: true };

  const errors = checkStrength(password, user.username);
  if (errors.length) return { errors, missing: false };

  const hash = await hashPassword(password);

  await store.mutate((all) => {
    const row = all[id];
    if (!row) return all;
    row.hash = hash;
    row.passwordChangedAt = now();
    row.passwordSetBy = String(by || '');
    row.failedAttempts = 0;
    row.lockedUntil = null;
    return all;
  });

  return { errors: [], missing: false, user: publicUser(await getUser(id)) };
}

/** Lift a lockout without touching the password. */
export async function unlock(id) {
  let found = false;
  await store.mutate((all) => {
    const row = all[id];
    if (!row) return all;
    row.failedAttempts = 0;
    row.lockedUntil = null;
    found = true;
    return all;
  });
  return found;
}

export async function countUsers() {
  return Object.keys(await store.read()).length;
}
