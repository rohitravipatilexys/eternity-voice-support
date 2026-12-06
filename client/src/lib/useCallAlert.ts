import { useCallback, useEffect, useRef, useState } from 'react';

const SUPPORTED = typeof window !== 'undefined' && 'Notification' in window;
const STORAGE_KEY = 'vsnode.desktop-alerts';

/** localStorage throws in a private window and can be blocked outright. */
function readPreference() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

function writePreference(on) {
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    /* the session still honours it, it just will not survive a reload */
  }
}

/**
 * Does the agent need telling, or can they already see the console?
 *
 * document.hidden alone was the wrong question, and it is the reason desktop
 * alerts looked broken: it is only true when the tab is in the background or
 * the window is minimised. A browser window sitting BEHIND another application
 * — the agent working in a spreadsheet, the console still "visible" on a
 * monitor they are not looking at — reports hidden === false, so the one case
 * that most needs a notification never produced one.
 *
 * document.hasFocus() covers that: it is false as soon as the window is not the
 * active one. Together they mean "the console is not what this person is
 * currently working in".
 */
function needsNotifying() {
  if (typeof document === 'undefined') return false;
  if (document.hidden) return true;
  // hasFocus is very widely supported, but guard rather than throw.
  return typeof document.hasFocus === 'function' ? !document.hasFocus() : false;
}

/**
 * Makes an incoming call noticeable when the console is not the tab in front —
 * which, on a support desk, is most of the day.
 *
 * Two layers, because they fail in different ways:
 *
 *  - The document title flashes. It needs no permission, cannot be blocked or
 *    switched off, and is what an agent actually sees in a background tab.
 *  - A desktop notification, only when the browser has granted permission, the
 *    agent has not switched them off, AND the console is not the thing they are
 *    looking at. With the page genuinely in front, the call band and the ring
 *    tone are already doing the job.
 *
 * On the switch: a page cannot revoke its own notification permission — once
 * granted, only the user can take it back in browser settings. So "off" is a
 * preference this app keeps and honours, not a change to the browser's grant.
 * Turning it back on therefore needs no second prompt.
 */
export function useCallAlert(incoming) {
  const [permission, setPermission] = useState(() =>
    SUPPORTED ? Notification.permission : 'unsupported',
  );
  const [enabled, setEnabled] = useState(readPreference);

  const isOn = SUPPORTED && permission === 'granted' && enabled;

  // Captured once, so a flash interrupted mid-cycle still restores the real
  // title rather than whatever half-state was on screen.
  const baseTitle = useRef(typeof document !== 'undefined' ? document.title : '');

  /* ------------------------------------------------------- title flash */

  useEffect(() => {
    if (!incoming) return undefined;

    const original = baseTitle.current;
    const caller = incoming.from ? String(incoming.from) : 'unknown number';
    let showing = false;

    const tick = () => {
      showing = !showing;
      document.title = showing ? `☎ Incoming — ${caller}` : original;
    };

    tick();
    const handle = setInterval(tick, 1100);

    return () => {
      clearInterval(handle);
      document.title = original;
    };
  }, [incoming]);

  /* ------------------------------------------------ desktop notification */

  useEffect(() => {
    if (!incoming || !isOn) return undefined;
    if (!needsNotifying()) return undefined;

    let notification;
    try {
      notification = new Notification('Incoming call', {
        body: `${incoming.from || 'Unknown number'} is calling the support line.`,
        // A tag means a second call replaces the first rather than stacking.
        tag: 'eternity-incoming-call',
        requireInteraction: true,
      });
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    } catch {
      // Some browsers throw for constructed notifications outside a service
      // worker; the title flash still covers it.
    }

    return () => {
      try {
        if (notification) notification.close();
      } catch {
        /* already gone */
      }
    };
  }, [incoming, isOn]);

  /* ------------------------------------------------------------ toggle */

  /**
   * Prove the alert works the moment it is switched on.
   *
   * A real call alert only appears when the console is not in front, so the
   * agent switching it on would otherwise see nothing and have no way to tell a
   * working setup from one the operating system is quietly swallowing —
   * Windows Focus Assist and Do Not Disturb both drop notifications without a
   * word. Showing one immediately turns that into something they can see.
   */
  function confirmEnabled() {
    try {
      const note = new Notification('Desktop alerts are on', {
        body: 'Incoming calls will appear here when the console is not in front.',
        tag: 'eternity-alerts-enabled',
      });
      note.onclick = () => {
        window.focus();
        note.close();
      };
      // Long enough to read, short enough not to linger in the tray.
      setTimeout(() => {
        try {
          note.close();
        } catch {
          /* already dismissed */
        }
      }, 6000);
    } catch {
      /* the toggle still worked; only the confirmation is missing */
    }
  }

  const toggle = useCallback(async () => {
    if (!SUPPORTED) return;

    if (isOn) {
      setEnabled(false);
      writePreference(false);
      return;
    }

    // Already granted and merely switched off — no prompt needed.
    if (Notification.permission === 'granted') {
      setEnabled(true);
      writePreference(true);
      confirmEnabled();
      return;
    }

    if (Notification.permission === 'denied') return;

    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === 'granted') {
        setEnabled(true);
        writePreference(true);
        confirmEnabled();
      }
    } catch {
      setPermission(Notification.permission);
    }
  }, [isOn]);

  return {
    supported: SUPPORTED,
    permission,
    /** The browser has refused; only the user can undo this, in settings. */
    blocked: SUPPORTED && permission === 'denied',
    isOn,
    toggle,
  };
}
