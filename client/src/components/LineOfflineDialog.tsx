import { useRef } from 'react';
import { useDialog } from '../lib/useDialog.ts';

/**
 * Shown when the console has been unable to reach its own server long enough
 * that it is clearly a fault rather than a blip.
 *
 * The strip appears after about four seconds, which is deliberately eager —
 * it is the honest answer to "why has the line gone quiet". A dialog on that
 * timer would be wrong: a server restart or one dropped wifi frame trips it,
 * and the agent would be dismissing a box about a problem that fixed itself
 * while they read it.
 *
 * A fault still unresolved after twenty seconds is different. Nobody is
 * taking calls, the agent cannot tell from the page they are working on, and
 * every ring in that window is a customer hearing nothing. That is worth
 * interrupting for.
 *
 * It closes itself the moment the connection comes back, because then there
 * is nothing left to acknowledge. Asking someone to dismiss a warning about
 * a problem that has already gone away teaches them to dismiss warnings.
 */
export default function LineOfflineDialog({ onDismiss }: { onDismiss: () => void }) {
  const modalRef = useRef(null);
  useDialog(true, onDismiss, modalRef);

  return (
    <div className="modal-backdrop">
      <div
        className="modal line-wait"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="offlineTitle"
        aria-describedby="offlineBody"
        ref={modalRef}
      >
        <div className="modal-head">
          <h2 id="offlineTitle">Lost contact with the console</h2>
          <button type="button" className="modal-x" onClick={onDismiss} aria-label="Dismiss">
            &times;
          </button>
        </div>

        <div className="modal-body">
          <p className="line-wait-live" role="status">
            <span className="line-wait-pulse line-wait-pulse-red" aria-hidden="true" />
            <span>No calls can ring in this browser.</span>
          </p>

          <p className="line-wait-copy" id="offlineBody">
            This tab cannot reach the support console. It keeps trying, and this message closes
            itself as soon as the connection comes back.
          </p>

          <p className="line-wait-copy line-wait-muted">
            If it does not clear, the server may have stopped. Reloading is safe — it will not
            drop a call that is already connected.
          </p>

          <div className="modal-foot">
            <button type="button" className="btn btn-default" onClick={onDismiss}>
              Dismiss
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
              autoFocus
            >
              Reload the page
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
