import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';

/**
 * The sign-in gate: username and password.
 *
 * The username is not a second password. There is one console account, and the
 * server knows its name already — what the field buys is that the console can
 * say who is signed in, in the header and in anything that later records who
 * handled a call. It is still checked, because a field that accepts anything
 * teaches people it means nothing.
 *
 * It also checks /api/health on mount, so a misconfigured server says so here
 * rather than failing with "Incorrect username or password" when the real
 * problem is that no password was ever configured.
 */
export default function LoginGate({ onSignIn }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState([]);

  useEffect(() => {
    let cancelled = false;
    api
      .health()
      .then((h) => {
        if (cancelled || !h) return;
        const found = [];
        if (!h.dashboardPasswordSet) {
          found.push('No dashboard password is configured on the server — sign-in cannot succeed.');
        }
        if (!h.endpointConfigured) {
          found.push('The Plivo browser endpoint is not configured — calls will not ring here.');
        }
        setWarnings(found);
      })
      .catch(() => {
        setWarnings(['The server is not responding. Is it running on port 8090?']);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onSignIn(username.trim(), password);
      // success unmounts this component, so there is nothing to reset
    } catch (err) {
      setError(err.message || 'Sign in failed');
      setBusy(false);
      // Only the password is cleared. Retyping a username you got right is
      // busywork, and the browser's own autofill puts it straight back anyway.
      setPassword('');
    }
  }

  return (
    <div className="gate">
      <form className="gate-card" onSubmit={handleSubmit}>
        {/* The same mark the sider carries, so the gate and the app behind it
            read as one product rather than two. */}
        <div className="gate-brand">
          <i aria-hidden="true">e</i>
          Eternity
        </div>

        <h1>Support Console</h1>
        <p className="muted">Internal use only. Sign in to receive customer calls.</p>

        {warnings.map((text) => (
          <p className="error" style={{ display: 'block' }} key={text}>
            {text}
          </p>
        ))}

        <label htmlFor="user">Username</label>
        <input
          type="text"
          id="user"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck="false"
          autoFocus
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />

        <label htmlFor="pwd">Password</label>
        <input
          type="password"
          id="pwd"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <button type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>

        {error ? (
          <p className="error" role="alert" style={{ display: 'block' }}>
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );
}
