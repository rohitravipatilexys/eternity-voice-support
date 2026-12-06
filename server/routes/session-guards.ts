import { canonicalRole } from '../../shared/contracts.ts';
import { getUser } from '../users.ts';

/** The session cookie says someone signed in. The role is separate. */
export function isSignedIn(req) {
  return Boolean(req.session && req.session.agent);
}

export function roleOf(req) {
  return canonicalRole(req.session && req.session.role);
}

/**
 * The signed-in account, if this session is still allowed to act as them.
 *
 * passwordChangedAt is copied onto the session at login. An admin reset moves
 * the account's stamp, and every session still carrying the old one stops
 * here. A self-service change writes the new stamp back onto that session
 * before it returns, so the call in progress is not dropped.
 */
export async function liveSession(req) {
  if (!isSignedIn(req)) return null;
  const user = await getUser(req.session.userId || '');
  if (!user) return null;
  const stamped = req.session.passwordChangedAt || '';
  const current = user.passwordChangedAt || '';
  if (stamped !== current) return null;
  return user;
}

/** Any live session, agent or administrator. */
export async function requireSignedIn(req, res, next) {
  if (!(await liveSession(req))) return res.status(401).json({ error: 'Not signed in.' });
  next();
}

/**
 * Admin-only routes.
 *
 * 403 rather than 404: the caller is signed in and this is a real endpoint,
 * so saying "not for you" is both true and more useful than pretending the
 * route does not exist to someone who can see it in the bundle anyway.
 */
export async function requireAdmin(req, res, next) {
  if (!(await liveSession(req))) return res.status(401).json({ error: 'Not signed in.' });
  if (roleOf(req) !== 'admin') return res.status(403).json({ error: 'Administrators only.' });
  next();
}

/**
 * Routes only an agent may use: dialling, call status, and writing the phone book.
 *
 * An admin is refused here for the same reason they get no SIP credentials —
 * the role reads, it does not act. Enforcing it in one place means a screen
 * that forgets to hide a button still cannot do the thing behind it.
 */
export async function requireAgent(req, res, next) {
  if (!(await liveSession(req))) return res.status(401).json({ error: 'Not signed in.' });
  if (roleOf(req) === 'admin') {
    return res.status(403).json({ error: 'Administrators cannot change this.' });
  }
  next();
}
