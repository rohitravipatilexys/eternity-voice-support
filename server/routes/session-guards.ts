export function isAgent(req) {
  return Boolean(req.session && req.session.agent);
}

/** 'dealer' or 'admin'. Sessions from before roles existed are dealers. */
export function roleOf(req) {
  return (req.session && req.session.role) || 'dealer';
}

export function requireAgent(req, res, next) {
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
export function requireAdmin(req, res, next) {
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
export function requireDealer(req, res, next) {
  if (!isAgent(req)) return res.status(401).json({ error: 'Not signed in.' });
  if (roleOf(req) === 'admin') {
    return res.status(403).json({ error: 'Administrators cannot change this.' });
  }
  next();
}
