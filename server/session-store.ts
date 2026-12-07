/**
 * Sessions that survive a restart.
 *
 * express-session falls back to its own MemoryStore when no store is given,
 * and that store lives in the process. Every `systemctl restart` therefore
 * signed out every agent mid-shift — and a signed-out tab is an unregistered
 * tab, so inbound calls stopped ringing until somebody noticed and logged
 * back in. Deploying during the working day was enough to silence the line.
 *
 * This keeps the same shape as the rest of the app's persistence: one JSON
 * file in the data directory, written through `jsonFile` so a crash halfway
 * through a write leaves the previous file intact. No new dependency, and
 * nothing for an operator to install or run.
 *
 * Reads are served from memory rather than the file. express-session calls
 * `get` on every authenticated request, and parsing the whole store that
 * often would be a silly amount of work for a handful of agents. The file is
 * the durable copy; the map is the working one.
 *
 * Writes are where the care is. With `resave: false` express-session still
 * calls `touch` on each request to push the expiry forward, which would mean
 * a file write per request. Touch therefore updates memory every time but
 * only reaches disk once the stored expiry is more than TOUCH_PERSIST_MS out
 * of date. The cost of that is bounded and understood: a restart can set a
 * session's expiry back by at most that much, which is invisible against a
 * twelve-hour cookie.
 */
import session from 'express-session';
import { config } from './config.ts';
import { jsonFile } from './json-file.ts';

interface StoredSession {
  /** The serialised session. Stored as text so a malformed record cannot
      poison the whole file when it is read back. */
  json: string;
  /** Epoch ms. Past this the record is dead and is pruned on next write. */
  expires: number;
}

/** How stale a persisted expiry may get before a touch writes to disk. */
const TOUCH_PERSIST_MS = 5 * 60 * 1000;

/** A session with no cookie expiry should not live forever. */
const FALLBACK_TTL_MS = 12 * 60 * 60 * 1000;

function expiryOf(sess, now: number) {
  const cookie = sess && sess.cookie;
  if (cookie) {
    if (cookie.expires) {
      const at = new Date(cookie.expires).getTime();
      if (!Number.isNaN(at)) return at;
    }
    if (typeof cookie.maxAge === 'number') return now + cookie.maxAge;
  }
  return now + FALLBACK_TTL_MS;
}

export class JsonSessionStore extends session.Store {
  private file = jsonFile<StoredSession>(() => config.sessionsFile);
  private live = new Map<string, StoredSession>();
  private ready: Promise<void>;
  /** False after a failed read. A later write would replace the file. */
  private writesEnabled = true;

  constructor() {
    super();
    this.ready = this.hydrate();
  }

  /* A missing file is a new store. Anything else — a torn read, a file that
     is not JSON — must not be overwritten. Persisting an empty map would
     replace every saved session with whatever this process has seen since
     the failed read. Memory still accepts logins; they last until restart. */
  private async hydrate() {
    try {
      const data = await this.file.read();
      const now = Date.now();
      for (const [sid, rec] of Object.entries(data)) {
        if (rec && typeof rec.json === 'string' && rec.expires > now) {
          this.live.set(sid, rec);
        }
      }
    } catch (error) {
      this.writesEnabled = false;
      console.error(
        '[sessions] could not read the session store; session writes are disabled until restart:',
        error.message,
      );
    }
  }

  /** Drop expired sessions, then mirror the map to disk when writes are allowed. */
  private persist(): Promise<void> {
    const now = Date.now();
    for (const [sid, rec] of this.live) {
      if (rec.expires <= now) this.live.delete(sid);
    }
    if (!this.writesEnabled) return Promise.resolve();
    const snapshot = Object.fromEntries(this.live);
    return this.file.mutate(() => snapshot).then(() => undefined);
  }

  get = (sid: string, done) => {
    this.ready
      .then(() => {
        const rec = this.live.get(sid);
        if (!rec) return done(null, null);
        if (rec.expires <= Date.now()) {
          this.live.delete(sid);
          return done(null, null);
        }
        /* A record that will not parse is a dead record, not a crash. The
           agent is asked to sign in again; everyone else is unaffected. */
        try {
          return done(null, JSON.parse(rec.json));
        } catch {
          this.live.delete(sid);
          return done(null, null);
        }
      })
      .catch((error) => done(error));
  };

  set = (sid: string, sess, done) => {
    this.ready
      .then(() => {
        this.live.set(sid, { json: JSON.stringify(sess), expires: expiryOf(sess, Date.now()) });
        return this.persist();
      })
      .then(() => done(null))
      .catch((error) => done(error));
  };

  destroy = (sid: string, done) => {
    this.ready
      .then(() => {
        this.live.delete(sid);
        return this.persist();
      })
      .then(() => done(null))
      .catch((error) => done(error));
  };

  touch = (sid: string, sess, done) => {
    this.ready
      .then(() => {
        const rec = this.live.get(sid);
        if (!rec) return undefined;
        const expires = expiryOf(sess, Date.now());
        const drift = expires - rec.expires;
        rec.expires = expires;
        // Memory is always current; disk only when it has drifted enough.
        return drift >= TOUCH_PERSIST_MS ? this.persist() : undefined;
      })
      .then(() => done(null))
      .catch((error) => done(error));
  };

  /** Sign-out everywhere, and the hook the tests use to start clean. */
  clear = (done?) => {
    this.ready
      .then(() => {
        this.live.clear();
        return this.persist();
      })
      .then(() => done && done(null))
      .catch((error) => done && done(error));
  };

  length = (done) => {
    this.ready
      .then(() => done(null, this.live.size))
      .catch((error) => done(error));
  };

  /** Resolves once every queued write has landed. Used by the tests. */
  idle() {
    return this.ready.then(() => this.file.idle());
  }
}
