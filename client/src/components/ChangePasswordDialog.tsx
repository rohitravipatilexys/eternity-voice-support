import { useRef, useState } from 'react';
import { useDialog } from '../lib/useDialog.ts';
import { api } from '../lib/api.ts';

/**
 * Change your own password.
 *
 * The current one is asked for even though being signed in already proves who
 * this is — it proves the person at the keyboard is the account holder rather
 * than whoever found the laptop unlocked.
 *
 * The confirmation field is checked here and not on the server, because it is
 * not a rule about passwords; it is a guard against a typo in a field nobody
 * can read back. The server never sees it.
 */
export default function ChangePasswordDialog({ minLength = 10, onClose }) {
  const modalRef = useRef(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);
  const [done, setDone] = useState(false);

  useDialog(true, onClose, modalRef);

  async function submit(event) {
    event.preventDefault();
    setErrors([]);

    if (next !== confirm) {
      setErrors(['The two new passwords do not match.']);
      return;
    }

    setBusy(true);
    try {
      await api.changePassword(current, next);
      setDone(true);
    } catch (err) {
      setErrors(err.details && err.details.length ? err.details : [err.message || 'Could not change it.']);
    } finally {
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
      <div className="modal" role="dialog" aria-modal="true" aria-label="Change password" ref={modalRef}>
        <div className="modal-head">
          <h2>Change password</h2>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>

        {done ? (
          <div className="modal-body">
            <p className="field-note muted" style={{ marginTop: 0 }}>
              Your password has been changed. You are still signed in — nothing else has to be
              done, and the change is recorded in the login log.
            </p>
            <div className="modal-foot">
              <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form className="modal-body" onSubmit={submit}>
            <label className="field-label" htmlFor="pwCurrent">
              Current password
            </label>
            <input
              className="text-field"
              id="pwCurrent"
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />

            <label className="field-label field-label-spaced" htmlFor="pwNext">
              New password
            </label>
            <input
              className="text-field"
              id="pwNext"
              type="password"
              autoComplete="new-password"
              required
              value={next}
              onChange={(event) => setNext(event.target.value)}
            />
            <p className="field-note muted">
              At least {minLength} characters, and not your username.
            </p>

            <label className="field-label field-label-spaced" htmlFor="pwConfirm">
              New password again
            </label>
            <input
              className="text-field"
              id="pwConfirm"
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
                {busy ? 'Changing…' : 'Change password'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
