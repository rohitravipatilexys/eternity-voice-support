import { useRef } from 'react';
import { useDialog } from '../lib/useDialog.ts';

/**
 * Shown once, the first time a tab signs in and finds that it is not the one
 * holding the support line.
 *
 * Standby keeps the strip for the rest of the session, because by then it is
 * a standing condition the agent already understands. The first time is not
 * that. Someone has signed in, the header says "Phone inactive in this tab",
 * the dialler is there, nothing rings, and the honest reading from the other
 * side of the screen is that the console is broken. One line of amber at the
 * top of a full page does not carry enough to correct that, and it is the
 * part of the page people have learned to skip.
 *
 * So the first encounter gets the whole explanation: that one browser at a
 * time is deliberate, that this one is signed in correctly, what still works
 * here, and how to move the line if it should be here instead. After that
 * the strip is enough.
 *
 * It is a dialog rather than a page because the agent cannot act on anything
 * else usefully until they know which it is — waiting for calls that will
 * never arrive is the failure this exists to prevent.
 */
export default function LineStandbyDialog({
  onTakeOver,
  onDismiss,
}: {
  onTakeOver: () => void;
  onDismiss: () => void;
}) {
  const modalRef = useRef(null);

  /* Esc dismisses. Nothing here changes who holds the line unless the agent
     presses the button that says so. */
  useDialog(true, onDismiss, modalRef);

  return (
    <div className="modal-backdrop">
      <div
        className="modal line-wait"
        role="dialog"
        aria-modal="true"
        aria-labelledby="standbyTitle"
        aria-describedby="standbyBody"
        ref={modalRef}
      >
        <div className="modal-head">
          <h2 id="standbyTitle">Calls are ringing in another browser</h2>
          <button type="button" className="modal-x" onClick={onDismiss} aria-label="Dismiss">
            &times;
          </button>
        </div>

        <div className="modal-body">
          <p className="line-wait-live" role="status">
            <span className="line-wait-pulse line-wait-pulse-grey" aria-hidden="true" />
            <span>You are signed in. This browser is on standby.</span>
          </p>

          <p className="line-wait-copy" id="standbyBody">
            The support line rings in one browser at a time, on purpose. Another browser claimed
            it first and is holding it, so incoming calls go there and not here. Nothing is wrong
            with this one.
          </p>

          <ul className="line-standby-points">
            <li>
              <strong>Call history, recordings and the phone book</strong> all work here as
              normal.
            </li>
            <li>
              <strong>Outgoing calls need the line.</strong> Take it over first, then dial.
            </li>
            <li>
              <strong>Taking over never cuts anyone off.</strong> If the other browser is on a
              call, the line moves across when that call ends.
            </li>
          </ul>

          <div className="modal-foot">
            <button type="button" className="btn btn-default" onClick={onDismiss}>
              Stay on standby
            </button>
            <button type="button" className="btn btn-primary" onClick={onTakeOver} autoFocus>
              Take over the line
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
