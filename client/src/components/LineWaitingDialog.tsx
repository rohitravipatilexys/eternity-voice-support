import { useRef } from 'react';
import { useDialog } from '../lib/useDialog.ts';

/**
 * Shown while this tab has asked for the support line and another tab still
 * holds it. That tab may be on a call, or it may not have released yet.
 *
 * A dialog rather than the strip the other line states use, because this one
 * is the direct answer to a button the agent has just pressed. The other
 * states are things that happened to the tab; this one is a request the agent
 * made, and a request deserves to be told what became of it.
 *
 * It is also the only place a takeover can be withdrawn. Before this there
 * was no way back: the request sat on the server until it was granted or it
 * expired, whichever came first.
 *
 * There is deliberately no button that seizes the line. The call in progress
 * is somebody talking to a customer, and nothing on this screen should be
 * able to cut it off — the wait ends when that conversation does.
 */
export default function LineWaitingDialog({ onCancel }: { onCancel: () => void }) {
  const modalRef = useRef(null);

  /* Esc withdraws the request rather than merely hiding this, so the dialog
     being gone always means the same thing. A dismissal that left the request
     queued invisibly is the bug this dialog exists to prevent. */
  useDialog(true, onCancel, modalRef);

  return (
    <div className="modal-backdrop">
      <div
        className="modal line-wait"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lineWaitTitle"
        ref={modalRef}
      >
        <div className="modal-head">
          <h2 id="lineWaitTitle">Waiting for the support line</h2>
          <button type="button" className="modal-x" onClick={onCancel} aria-label="Cancel the request">
            &times;
          </button>
        </div>

        <div className="modal-body">
          <p className="line-wait-live" role="status">
            <span className="line-wait-pulse" aria-hidden="true" />
            <span>Waiting for the other tab.</span>
          </p>

          <p className="line-wait-copy">
            The other tab holds the phone line. The line will move here when that tab releases
            it. Any call in progress will continue uninterrupted.
          </p>

          <p className="line-wait-copy line-wait-muted">
            Leave this tab open. Closing this message cancels the request and leaves the line
            where it is.
          </p>

          <div className="modal-foot">
            <button type="button" className="btn btn-default" onClick={onCancel} autoFocus>
              Cancel request
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
