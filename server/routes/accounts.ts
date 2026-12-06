import { config } from '../config.ts';
import { releasePhoneLineForSession } from '../phone-line.ts';
import { logLogin } from '../logs.ts';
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
} from '../users.ts';
import { createApiRouter } from './api-router.ts';
import { isAgent, roleOf, liveSession, requireAgent, requireAdmin } from './session-guards.ts';

export const accountsRouter = createApiRouter();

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

accountsRouter.get('/session', async (req, res) => {
  if (!(await liveSession(req))) return res.status(401).json({ error: 'Not signed in.' });
  const creds = endpointCredentials(res, req.session.user, roleOf(req));
  if (creds) res.json(creds);
});

accountsRouter.post('/session', async (req, res) => {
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
    req.session.passwordChangedAt = account.passwordChangedAt || '';
    req.session.save((saveErr) => {
      if (saveErr) {
        // Drop the session before the response ends, or the cookie middleware
        // will save it anyway and the 500 still signs the agent in.
        req.session = null;
        return res.status(500).json({ error: 'Could not start a session.' });
      }
      logLogin({ user: account.username, role: account.role, event: 'Login', req });
      res.json(creds);
    });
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
 * This session survives. Signing someone out of the console because they
 * improved their password would be a small punishment for doing the right
 * thing — and on this app it could drop a call. The new password stamp is
 * saved onto this session so the check that revokes every other session
 * still recognises this one.
 */
accountsRouter.post('/password', requireAgent, async (req, res) => {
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
  if (!result.user) return res.status(500).json({ error: 'Could not update the session.' });

  // The password is already stored. Record that even if this session cannot
  // be renewed, so the audit is not missing a change that took effect.
  logLogin({ user: user.username, role: user.role, event: 'Password changed', req });
  req.session.passwordChangedAt = result.user.passwordChangedAt || '';
  req.session.save((saveErr) => {
    if (saveErr) {
      req.session = null;
      return res.status(500).json({
        error: 'Your password was changed. Sign in again with the new password.',
      });
    }
    res.json({ ok: true, minLength: MIN_LENGTH });
  });
});

/* ---------------------------------------------------- admin: accounts */

accountsRouter.get('/users', requireAdmin, async (_req, res) => {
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
accountsRouter.post('/users/:id/password', requireAdmin, async (req, res) => {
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

accountsRouter.post('/users/:id/unlock', requireAdmin, async (req, res) => {
  const id = String(req.params.id || '');
  const target = await getUser(id);
  if (!target) return res.status(404).json({ error: 'No such user.' });

  await unlock(id);
  logLogin({ user: req.session.user, role: 'admin', event: `Unlocked ${target.username}`, req });
  res.json({ user: publicUser(await getUser(id)) });
});

accountsRouter.post('/logout', (req, res) => {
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
