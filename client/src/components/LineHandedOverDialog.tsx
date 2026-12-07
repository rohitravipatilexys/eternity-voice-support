import { useRef } from 'react';
import { useDialog } from '../lib/useDialog.ts';

/**
 * Shown once, at the moment this tab stops taking calls.
 *
 * Standby gets a strip because it is a standing condition: this tab never had
 * the line and nothing has changed. A handover is the opposite — the agent
 * was on duty a second ago and is not any more, and they did not ask for
 * that. A change of that size should interrupt rather than wait to be
 * noticed, because the cost of missing it is sitting in front of a console
 * believing calls will arrive while they ring somewhere else.
 *
 * It appears once per handover and then gives way to the strip, so the page
 * is never blocked for longer than it takes to read. The effect in
 * PlivoProvider arms it again the next time this tab holds the line, so a
 * second handover is announced as loudly as the first.
 *
 * Taking the line back is offered here because this is exactly where the
 * agent will want it, and because the alternative — hunting for a button in
 * a strip they have just dismissed — is how a desk ends up with nobody
 * registered.
 */
export default function LineHandedOverDialog({
  onTakeOver,
  onDismiss,
}: {
  onTakeOver: () => void;
  onDismiss: () => void;
}) {
  const modalRef = useRef(null);

  /* Esc dismisses rather than reclaims. Dismissing changes nothing about who
     holds the line; it only acknowledges the message, and the strip stays
     behind it as the standing reminder. */
  useDialog(true, onDismiss, modalRef);

  return (
    <div className="modal-backdrop">
      <div
        className="modal line-wait"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="handoverTitle"
        aria-describedby="handoverBody"
        ref={modalRef}
      >
        <div className="modal-head">
          <h2 id="handoverTitle">This tab is no longer taking calls</h2>
          <button type="button" className="modal-x" onClick={onDismiss} aria-label="Dismiss">
            &times;
          </button>
        </div>

        <div className="modal-body">
          <p className="line-wait-copy" id="handoverBody">
            Another tab asked for the support line and this one handed it over. Incoming calls
            now ring there, not here.
          </p>

          <p className="line-wait-copy line-wait-muted">
            Call history, the phone book and everything else on this tab still work. Only the
            phone has moved.
          </p>

          <div className="modal-foot">
            <button type="button" className="btn btn-default" onClick={onDismiss}>
              Continue without it
            </button>
            <button type="button" className="btn btn-primary" onClick={onTakeOver} autoFocus>
              Take the line back
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
