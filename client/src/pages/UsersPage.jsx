import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '../components/AppShell.jsx';
import { useDialog } from '../lib/useDialog.js';
import { useMediaQuery } from '../lib/useMediaQuery.js';
import { api } from '../lib/api.js';
import { fmtIstShort } from '../lib/format.js';

const STACK_BELOW = '(max-width: 767.98px)';

const ROLE_LABEL = { dealer: 'Takes calls', admin: 'Administrator' };

/**
 * Set a password for somebody else.
 *
 * No current password: an admin resetting an account does not have one, which
 * is the entire point of a reset. What makes that accountable is the login
 * log, which records who did it and to whom — so the dialog says so rather
 * than letting it happen quietly.
 */
function ResetDialog({ user, minLength, onDone, onClose }) {
  const modalRef = useRef(null);
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);

  useDialog(true, onClose, modalRef);

  async function submit(event) {
    event.preventDefault();
    setErrors([]);
    if (next !== confirm) {
      setErrors(['The two passwords do not match.']);
      return;
    }

    setBusy(true);
    try {
      const body = await api.setUserPassword(user.id, next);
      onDone(body.user);
    } catch (err) {
      setErrors(err.details && err.details.length ? err.details : [err.message || 'Could not set it.']);
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="Reset password" ref={modalRef}>
        <div className="modal-head">
          <h2>Reset password</h2>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>

        <form className="modal-body" onSubmit={submit}>
          <p className="field-note muted" style={{ marginTop: 0 }}>
            Setting a new password for <strong>{user.username}</strong>. They are not told — pass
            it on yourself, and ask them to change it. This is recorded in the login log under
            your name.
          </p>

          <label className="field-label field-label-spaced" htmlFor="resetNext">
            New password
          </label>
          <input
            className="text-field"
            id="resetNext"
            type="password"
            autoComplete="new-password"
            autoFocus
            required
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
          <p className="field-note muted">At least {minLength} characters.</p>

          <label className="field-label field-label-spaced" htmlFor="resetConfirm">
            New password again
          </label>
          <input
            className="text-field"
            id="resetConfirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />

          {errors.length ? (
            <div className="form-errors" role="alert">
              {errors.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </div>
          ) : null}

          <div className="modal-foot">
            <button type="button" className="btn-plain" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Setting…' : 'Set password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * The accounts, for an admin.
 *
 * Listing and resetting, not creating or deleting. A second agent account
 * would be an agent who cannot take a call — Plivo registers one browser per
 * endpoint, so a real directory needs an endpoint per person first. Offering
 * an "Add user" button before that exists would be offering something that
 * does not work.
 */
export default function UsersPage({ creds, onSignOut }) {
  const [users, setUsers] = useState([]);
  const [minLength, setMinLength] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resetting, setResetting] = useState(null);

  const stacked = useMediaQuery(STACK_BELOW);

  const load = useCallback(async () => {
    try {
      const body = await api.users();
      setUsers(body.users || []);
      if (body.minLength) setMinLength(body.minLength);
      setError('');
    } catch (err) {
      if (err.status === 401) onSignOut();
      else setError(err.message || 'Could not load the accounts.');
    } finally {
      setLoading(false);
    }
  }, [onSignOut]);

  useEffect(() => {
    load();
  }, [load]);

  async function lift(user) {
    setNotice('');
    try {
      await api.unlockUser(user.id);
      setNotice(`${user.username} can sign in again.`);
      await load();
    } catch (err) {
      setError(err.message || 'Could not unlock that account.');
    }
  }

  return (
    <AppShell
      title="Users"
      subtitle={`${users.length} account${users.length === 1 ? '' : 's'}`}
      creds={creds}
      onSignOut={onSignOut}
    >
      <section className="panel">
        <div className="panel-head">
          <h2>Accounts</h2>
        </div>

        {error ? (
          <p className="panel-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? <p className="panel-note">{notice}</p> : null}

        <div className={`table-wrap${stacked ? ' stacked' : ''}`}>
          <table className="calls contacts">
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col">Role</th>
                <th scope="col">Last sign-in</th>
                <th scope="col">Password last set</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 ? (
                <tr className="empty">
                  <td colSpan={5}>{loading ? 'Loading…' : 'No accounts.'}</td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr key={user.id}>
                    <td data-label="User">
                      <span className="contact-name">{user.username}</span>
                      {user.username === creds.signedInAs ? (
                        <span className="muted"> — you</span>
                      ) : null}
                    </td>
                    <td data-label="Role">
                      <span className={`pill pill-${user.role === 'admin' ? 'info' : 'ok'}`}>
                        {ROLE_LABEL[user.role] || user.role}
                      </span>
                    </td>
                    <td data-label="Last sign-in">
                      {user.lastLoginAt ? fmtIstShort(user.lastLoginAt) : 'never'}
                    </td>
                    <td data-label="Password last set">
                      {user.passwordChangedAt ? fmtIstShort(user.passwordChangedAt) : '—'}
                      {user.passwordSetBy ? (
                        <span className="muted"> by {user.passwordSetBy}</span>
                      ) : null}
                    </td>
                    <td data-label="Actions">
                      <span className="row-actions">
                        {user.locked ? (
                          <button type="button" className="row-btn" onClick={() => lift(user)}>
                            Unlock
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="row-btn"
                          onClick={() => setResetting(user)}
                        >
                          Reset password
                        </button>
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <p className="field-note muted">
        Accounts are created from the server configuration the first time the console runs. After
        that the stored password is the one that counts — editing <code>.env</code> no longer
        changes it.
      </p>

      {resetting ? (
        <ResetDialog
          key={resetting.id}
          user={resetting}
          minLength={minLength}
          onClose={() => setResetting(null)}
          onDone={(updated) => {
            setResetting(null);
            setNotice(`New password set for ${updated.username}.`);
            load();
          }}
        />
      ) : null}
    </AppShell>
  );
}
