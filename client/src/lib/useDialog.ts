import type { RefObject } from 'react';
import { useEffect } from 'react';

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * Esc to dismiss, and Tab stays inside while the dialog is up.
 *
 * Both dialogs in the console need exactly this, and a focus trap is the kind
 * of thing that is quietly wrong in the second copy — it was written once for
 * the dial pad and is shared from here rather than pasted.
 *
 * `offsetParent === null` filters out anything hidden, which matters because
 * the dial pad's country picker disappears the moment an agent types a "+".
 * A trap that still counted it would send Tab to an element that is not there.
 */
export function useDialog(open: boolean, close: () => void, ref: RefObject<HTMLElement>) {
  useEffect(() => {
    if (!open) return undefined;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab' || !ref.current) return;

      const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (node) => node.offsetParent !== null,
      );
      if (!items.length) return;

      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, close, ref]);
}
