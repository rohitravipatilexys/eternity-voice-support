/**
 * JSON API for the React console. Same contract as the PHP build's /api/*.php,
 * minus the extension:
 *
 *   GET    /api/session      am I signed in?  -> endpoint credentials or 401
 *   POST   /api/session      username + password sign-in -> credentials
 *   POST   /api/logout       end the session
 *   GET    /api/calls        call list (polled)
 *   GET    /api/contacts     phone book
 *   POST   /api/contacts     add one
 *   PUT    /api/contacts/:id change one
 *   DELETE /api/contacts/:id remove one
 *   POST   /api/call-status  reflect what happened in the browser
 *   GET    /api/recording    stream one recording through this server
 *   GET    /api/health       config sanity check, no auth
 */
import { Router } from 'express';
import fs from 'node:fs';
import { config, configSources, baseUrl } from '../config.js';
import { listCalls, getCall, patchCall, countCalls, now } from '../store.js';
import { updatePhoneLine, releasePhoneLineForSession, LEASE_MS } from '../phone-line.js';
import {
  listContacts,
  getContact,
  createContact,
  updateContact,
  deleteContact,
  countContacts,
} from '../contacts.js';
import {
  parseRange,
  estimate as estimateRange,
  freeBytes,
  build as buildArchive,
  claim,
  archiveName,
  TTL_MS,
} from '../downloads.js';
import { callsToCsv } from '../call-list.js';
import { fetchRecording, sendRange, recordingExtension } from '../recordings.js';
import {
  authenticate,
  listUsers,
  getUser,
  publicUser,
  setPassword,
  unlock,
  verifyPassword,
  countUsers,
  MIN_LENGTH,
} from '../users.js';
import {
  logLogin,
  listLogins,
  logContactChange,
  listContactChanges,
  describeEdit,
} from '../logs.js';

export const apiRouter = Router();

/*
 * Express 4 does not catch a rejected promise from an async route. On Node 18
 * that unhandled rejection ends the process. A corrupt contacts or login file
 * throws on purpose, so every handler has to land in the error middleware,
 * which answers 500 and leaves the server up.
 */
for (const method of ['get', 'post', 'put', 'delete']) {
  const register = apiRouter[method].bind(apiRouter);
  apiRouter[method] = (path, ...handlers) => register(path, ...handlers.map((handler) => {
    if (typeof handler !== 'function' || handler.length >= 4) return handler;
    return (req, res, next) => {
      try {
        const result = handler(req, res, next);
        if (result && typeof result.catch === 'function') result.catch(next);
      } catch (error) {
        next(error);
      }
    };
  }));
}

/* ------------------------------------------------------------- helpers */

/* sameSecret lived here while the two passwords were plain strings in the
   config. Comparing them is users.js's job now, against a scrypt hash — the
   constant-time compare moved with it. */

function isAgent(req) {
  return Boolean(req.session && req.session.agent);
}

/** 'dealer' or 'admin'. Sessions from before roles existed are dealers. */
function roleOf(req) {
  return (req.session && req.session.role) || 'dealer';
}

function requireAgent(req, res, next) {
  if (!isAgent(req)) return res.status(401).json({ error: 'Not signed in.' });
  next();
}

/**
 * Admin-only routes.
 *
 * 403 rather than 404: the caller is signed in and this is a real endpoint,
 * so saying "not for you" is both true and more useful than pretending the
 * route does not exist to someone who can see it in the bundle anyway.
 */
function requireAdmin(req, res, next) {
  if (!isAgent(req)) return res.status(401).json({ error: 'Not signed in.' });
  if (roleOf(req) !== 'admin') return res.status(403).json({ error: 'Administrators only.' });
  next();
}

/**
 * The dealer's own routes: dialling, call status, and writing the phone book.
 *
 * An admin is refused here for the same reason they get no SIP credentials —
 * the role reads, it does not act. Enforcing it in one place means a screen
 * that forgets to hide a button still cannot do the thing behind it.
 */
function requireDealer(req, res, next) {
  if (!isAgent(req)) return res.status(401).json({ error: 'Not signed in.' });
  if (roleOf(req) === 'admin') {
    return res.status(403).json({ error: 'Administrators cannot change this.' });
  }
  next();
}

/**
 * What the console needs to register with Plivo.
 *
 * This hands the SIP password to the browser, because the Browser SDK has to
 * register with it client-side. So anyone who knows the dashboard password can
 * read the SIP password — acceptable for a demo, not for production. The PHP
 * build has exactly the same property; see the README.
 */
function endpointCredentials(res, signedInAs, role = 'dealer') {
  /*
   * An admin is handed no SIP credentials at all.
   *
   * The requirements say administrators neither make nor receive calls, and
   * this is where that is actually true: without a username and password the
   * browser never registers the endpoint, so Plivo has nowhere to ring. A
   * hidden button would have been a decoration on top of a console that was
   * still holding the line — and since Plivo gives one registration per
   * endpoint, an admin with a tab open would have been taking the dealer's
   * calls.
   */
  if (role === 'admin') {
    return {
      signedInAs: String(signedInAs || ''),
      role: 'admin',
      username: '',
      password: '',
      supportNumber: String(config.number || ''),
      countryCode: String(config.countryCode || ''),
      recordCalls: Boolean(config.recordCalls),
    };
  }

  const username = String(config.endpointUsername || '');
  const password = String(config.endpointPassword || '');
  if (username === '' || password === '') {
    res.status(500).json({ error: 'Plivo endpoint credentials are not configured.' });
    return null;
  }
  /* countryCode rides along so the browser can format and promote numbers the
     same way normaliseSipTarget does server-side. Without it the console had
     to either hardcode +91 or show a bare '+' in front of a national number. */
  /* signedInAs is the agent who passed the gate; username/password are the
     SIP endpoint's. Two different things, named apart on purpose — the console
     shows the first and registers with the second. */
  return {
    signedInAs: String(signedInAs || ''),
    role: 'dealer',
    username,
    password,
    supportNumber: String(config.number || ''),
    countryCode: String(config.countryCode || ''),
    /* The in-call dialog says "Connected · recording". Whether that second
       word is true is a server setting, so the server has to say — a console
       that claims every call is recorded when RECORD_CALLS is off would be
       telling the agent something false about a call they are on. */
    recordCalls: Boolean(config.recordCalls),
  };
}

/* ------------------------------------------------------------ session */

apiRouter.get('/session', (req, res) => {
  if (!isAgent(req)) return res.status(401).json({ error: 'Not signed in.' });
  const creds = endpointCredentials(res, req.session.user, roleOf(req));
  if (creds) res.json(creds);
});

apiRouter.post('/session', async (req, res) => {
  const suppliedUser = String((req.body && req.body.username) || '').trim();
  const supplied = String((req.body && req.body.password) || '');

  if ((await countUsers()) === 0) {
    return res.status(500).json({ error: 'No accounts are configured on the server.' });
  }

  /*
   * One message whichever half was wrong, and whichever account was meant —
   * a locked account included.
   *
   * A separate "unknown user" would hand an attacker a free oracle: try names
   * until the wording changes, then attack the password knowing the account
   * is real. "This account is locked" is the same oracle wearing a helpful
   * face. The log records which it was; the screen does not.
   */
  const attempt = await authenticate(suppliedUser, supplied);
  if (!attempt.ok) {
    const event = attempt.reason === 'locked' ? 'Refused: account locked' : 'Failed sign-in';
    logLogin({ user: suppliedUser || '(blank)', role: '', event, req });
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }

  const account = attempt.user;

  // The stored spelling, not what was typed, so the header reads the same
  // however the agent capitalised it.
  const creds = endpointCredentials(res, account.username, account.role);
  if (!creds) return;

  // New session id on privilege change, so a fixed cookie cannot be reused.
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'Could not start a session.' });
    req.session.agent = true;
    req.session.user = account.username;
    req.session.userId = account.id;
    req.session.role = account.role;
    logLogin({ user: account.username, role: account.role, event: 'Login', req });
    req.session.save(() => res.json(creds));
  });
});

/* ------------------------------------------------------- passwords */

/**
 * Change your own.
 *
 * The current password is required even though the session already proves who
 * this is: it proves the person at the keyboard is the account holder rather
 * than whoever found the laptop unlocked.
 *
 * The session survives. Signing someone out of the console because they
 * improved their password would be a small punishment for doing the right
 * thing — and on this app it could drop a call.
 */
apiRouter.post('/password', requireAgent, async (req, res) => {
  const current = String((req.body && req.body.current) || '');
  const next = String((req.body && req.body.next) || '');

  const user = await getUser(req.session.userId || '');
  if (!user) return res.status(401).json({ error: 'Not signed in.' });

  if (!(await verifyPassword(current, user.hash))) {
    logLogin({ user: user.username, role: user.role, event: 'Failed password change', req });
    return res.status(401).json({ error: 'That is not your current password.' });
  }

  if (current === next) {
    return res.status(400).json({ error: 'The new password is the same as the old one.' });
  }

  const result = await setPassword(user.id, next, user.username);
  if (result.errors.length) {
    return res.status(400).json({ error: result.errors[0], errors: result.errors });
  }

  logLogin({ user: user.username, role: user.role, event: 'Password changed', req });
  res.json({ ok: true, minLength: MIN_LENGTH });
});

/* ---------------------------------------------------- admin: accounts */

apiRouter.get('/users', requireAdmin, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ users: await listUsers(), minLength: MIN_LENGTH });
});

/**
 * An admin setting someone else's password — or their own.
 *
 * No current password here, because an admin resetting an account does not
 * have one. That is the whole point of a reset, and it is why the login log
 * records who did it: an administrator can take over any account on this
 * console, so the trail is the only thing that makes that accountable.
 */
apiRouter.post('/users/:id/password', requireAdmin, async (req, res) => {
  const id = String(req.params.id || '');
  const next = String((req.body && req.body.next) || '');

  const target = await getUser(id);
  if (!target) return res.status(404).json({ error: 'No such user.' });

  const result = await setPassword(id, next, req.session.user);
  if (result.errors.length) {
    return res.status(result.missing ? 404 : 400).json({
      error: result.errors[0],
      errors: result.errors,
    });
  }

  logLogin({
    user: req.session.user,
    role: 'admin',
    event: `Password reset for ${target.username}`,
    req,
  });
  res.json({ user: result.user });
});

apiRouter.post('/users/:id/unlock', requireAdmin, async (req, res) => {
  const id = String(req.params.id || '');
  const target = await getUser(id);
  if (!target) return res.status(404).json({ error: 'No such user.' });

  await unlock(id);
  logLogin({ user: req.session.user, role: 'admin', event: `Unlocked ${target.username}`, req });
  res.json({ user: publicUser(await getUser(id)) });
});

apiRouter.post('/logout', (req, res) => {
  if (!req.session) return res.json({ ok: true });
  if (req.session.agent) {
    logLogin({ user: req.session.user, role: roleOf(req), event: 'Sign out', req });
  }
  releasePhoneLineForSession(req.sessionID);
  req.session.destroy(() => {
    res.clearCookie('vsnode.sid');
    res.json({ ok: true });
  });
});

/* -------------------------------------------------------------- calls */

apiRouter.post('/phone-line', requireDealer, (req, res) => {
  const { tabId, action, busy } = req.body || {};
  if (typeof tabId !== 'string' || !/^[a-f0-9-]{36}$/.test(tabId)
      || !['claim', 'watch', 'takeover', 'release'].includes(action)) {
    return res.status(400).json({ error: 'Invalid phone line request.' });
  }
  const state = updatePhoneLine(req.sessionID + ':' + tabId, action, busy === true);
  res.json({ state, leaseMs: LEASE_MS });
});

apiRouter.get('/calls', requireAgent, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const since = typeof req.query.since === 'string' ? req.query.since : '';
    res.json({ calls: await listCalls(Infinity, since) });
  } catch (error) {
    next(error);
  }
});

apiRouter.post('/call-status', requireDealer, async (req, res) => {
  const uuid = String((req.body && req.body.uuid) || '');
  const status = String((req.body && req.body.status) || '');

  if (!['in-progress', 'completed', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'bad status' });
  }
  if (uuid === '') return res.status(400).json({ error: 'missing uuid' });

  const patch = { status };
  if (status === 'in-progress') patch.answeredAt = now();
  else patch.endedAt = now();

  /*
   * patchCall, not upsertCall: this must never create a record.
   *
   * The browser reports on the leg Plivo rang in the browser, and that leg has
   * its own CallUUID — not the UUID of the call the webhooks recorded. Creating
   * a row from it produced a phantom "Unknown / Unknown" duplicate of a call
   * that was already in the history, with no numbers, no cause and no duration,
   * which then counted towards the Handled total.
   *
   * Dropping an unknown UUID loses nothing: the webhooks are the source of
   * truth for every field, and this call only ever refined a status they had
   * already written.
   */
  const applied = await patchCall(uuid, patch);
  res.json({ ok: true, applied });
});

/* ----------------------------------------------------------- contacts */

/**
 * The phone book.
 *
 * Validation lives in contacts.js rather than here, because the duplicate
 * check has to run against the same snapshot the write lands on — doing it in
 * the route would leave a window where two requests both see no clash.
 *
 * Errors come back as a list as well as a message: a form with two mistakes in
 * it should not have to be submitted twice to learn about both.
 */
function saveFailed(res, result) {
  if (result.missing) return res.status(404).json({ error: 'No such contact.' });
  const duplicate = result.errors.some((text) => text.includes('already has that number'));
  return res.status(duplicate ? 409 : 400).json({
    error: result.errors[0],
    errors: result.errors,
  });
}

apiRouter.get('/contacts', requireAgent, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ contacts: await listContacts() });
});

apiRouter.post('/contacts', requireDealer, async (req, res) => {
  const result = await createContact(req.body || {});
  if (result.errors.length) return saveFailed(res, result);
  logContactChange({ user: req.session.user, action: 'added', contact: result.contact, detail: 'added' });
  res.status(201).json({ contact: result.contact });
});

apiRouter.put('/contacts/:id', requireDealer, async (req, res) => {
  const id = String(req.params.id || '');
  /* Read it first: the change history says WHAT changed, and that cannot be
     worked out from the version that replaced it. */
  const before = await getContact(id);
  const result = await updateContact(id, req.body || {});
  if (result.errors.length) return saveFailed(res, result);
  logContactChange({
    user: req.session.user,
    action: 'edited',
    contact: result.contact,
    detail: before ? describeEdit(before, result.contact) : 'edited',
  });
  res.json({ contact: result.contact });
});

apiRouter.delete('/contacts/:id', requireDealer, async (req, res) => {
  const id = String(req.params.id || '');
  const before = await getContact(id);
  const removed = await deleteContact(id);
  if (!removed) return res.status(404).json({ error: 'No such contact.' });
  logContactChange({ user: req.session.user, action: 'removed', contact: before, detail: 'removed' });
  res.json({ ok: true });
});

/* -------------------------------------------------------- admin only */

apiRouter.get('/login-logs', requireAdmin, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ entries: await listLogins() });
});

apiRouter.get('/contact-log', requireAdmin, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ entries: await listContactChanges() });
});

/* ---------------------------------------------------------- downloads */

/**
 * Downloading is the admin's, not the agent's.
 *
 * The requirements gave the agent their own calls as well; this console does
 * not, by choice. The guard is requireAdmin rather than a hidden nav item,
 * because a link that is merely not shown is still a URL anyone can type —
 * the agent's session is refused here, not just unoffered.
 *
 * Should the agent get it back, these four lines and the sider item in
 * SideNav.jsx are the whole change, and the ownership check on a built
 * archive already keeps one person's ZIP out of another's hands.
 */

apiRouter.post('/downloads/estimate', requireAdmin, async (req, res) => {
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
  });
});

apiRouter.post('/downloads', requireAdmin, async (req, res) => {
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
    res.json({ ...built, ttlMinutes: Math.round(TTL_MS / 60000) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not build the archive.' });
  }
});

apiRouter.get('/downloads/calls.csv', requireAdmin, async (req, res) => {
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
apiRouter.get('/downloads/:id', requireAdmin, (req, res) => {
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

/** The call list on its own, for a range — no recordings, nothing written. */
/* ---------------------------------------------------------- recording */

/**
 * Streams a recording to a signed-in user.
 *
 * Plivo's recording URLs need HTTP Basic auth with the account credentials.
 * Linking to them straight from the console would either not play at all or
 * push those credentials into the browser, so this fetches server-side and
 * relays the audio. The account credentials never leave the server.
 *
 * The fetching, the cache behind it and the Range handling all moved to
 * recordings.js when the Downloads page needed the same bytes — two copies of
 * the Plivo host check would have been one too many.
 */
apiRouter.get('/recording', requireAgent, async (req, res) => {
  const uuid = String(req.query.uuid || '');
  if (uuid === '') return res.status(400).json({ error: 'missing uuid' });

  const call = await getCall(uuid);
  if (!call || !call.recordingUrl) {
    return res.status(404).json({ error: 'No recording for that call.' });
  }

  let audio;
  try {
    audio = await fetchRecording(call);
  } catch (err) {
    return res.status(err.status || 502).json({
      error: err.message || 'Could not fetch the recording.',
      detail: err.detail || null,
    });
  }

  const safeName = uuid.replace(/[^A-Za-z0-9_-]/g, '');
  res.set('Content-Type', audio.type);
  res.set('Content-Disposition', `inline; filename="call-${safeName}.${recordingExtension()}"`);
  res.set('Cache-Control', 'private, max-age=600');

  return sendRange(req, res, audio.body);
});

/* ------------------------------------------------------------- health */

/** No auth: this is what you hit before Plivo is wired up at all. */
apiRouter.get('/health', async (req, res) => {
  const root = baseUrl(req);
  res.json({
    ok: true,
    app: 'node',
    nodeVersion: process.version,
    configSources: configSources(),
    phpConfigFound: config.phpConfigFound,
    phpConfigPath: config.phpConfigPath,
    endpointConfigured: Boolean(config.endpointUsername && config.endpointPassword),
    dashboardPasswordSet: Boolean(config.dashboardPassword),
    accounts: await countUsers(),
    supportNumber: config.number || null,
    recordingEnabled: config.recordCalls,
    baseUrl: root,
    answerUrl: `${root}/plivo/answer`,
    outboundUrl: `${root}/plivo/outbound`,
    hangupUrl: `${root}/plivo/hangup`,
    dataFile: config.dataFile,
    storedCalls: await countCalls(),
    contactsFile: config.contactsFile,
    storedContacts: await countContacts(),
  });
});
