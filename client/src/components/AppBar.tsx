import { useCallback, useEffect, useRef, useState } from 'react';
import Radar from './Radar.tsx';
import { useMediaQuery } from '../lib/useMediaQuery.ts';
import { fmtNumberSpaced } from '../lib/phone-format.ts';

/**
 * The support line's state, shown beside the number in the bar.
 *
 * The standby card used to carry this. It said the same two things the header
 * already said — the line and whether it was up — a few centimetres apart, so
 * the card was folded in here and the duplication went with it.
 */
const LINE_STATES = {
  ok: { tone: 'ok', label: 'Listening', hint: 'Calls to this number ring in this browser. Keep the tab open.' },
  bad: { tone: 'bad', label: 'Not registered', hint: 'This browser is not registered with Plivo — calls will not ring here.' },
  connecting: { tone: 'connecting', label: 'Connecting', hint: 'Registering this browser with Plivo…' },
};

const MENU_ITEMS = 'button:not([disabled]), a[href]';

/**
 * Long enough to cross the 8px gap between the trigger and the menu without
 * it snapping shut, short enough that it does not linger once the pointer has
 * genuinely left.
 */
const HOVER_CLOSE_DELAY = 220;

/**
 * Only devices that actually hover. A phone reports hover: none, and a menu
 * that opens on a simulated hover would fight the tap that follows.
 */
const CAN_HOVER = '(hover: hover) and (pointer: fine)';

function BellIcon({ off }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
      {off ? <line x1="3" y1="3" x2="21" y2="21" /> : null}
    </svg>
  );
}

function KeyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="8" cy="15" r="4" />
      <path d="M10.8 12.2 20 3m-3 3 2 2m-4 0 2 2" />
    </svg>
  );
}

function SignOutIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

/**
 * Ant Design's Layout.Header: the page title on the left, account and status
 * on the right, over the content column.
 *
 * This is the old TopBar with its brand block and back arrow removed — the
 * sider carries both now — and the page title put in their place. The line
 * group is unchanged: it is still the menu trigger, opening on hover where
 * hovering exists, because that is how it was asked for. The Phone book item
 * left the menu when the sider gained it; keeping both would have been two
 * routes to one screen, one of them hidden.
 */
export default function AppBar({
  title,
  subtitle,
  role = 'dealer',
  supportNumber,
  registration,
  alerts,
  user,
  onChangePassword,
  onSignOut,
}) {
  const isAdmin = role === 'admin';

  const line = registration
    ? LINE_STATES[registration.cls || 'connecting'] || LINE_STATES.connecting
    : null;

  /* Desktop alerts announce an incoming call, and an admin never gets one. */
  const showAlerts = !isAdmin && alerts && alerts.supported;
  const hasMenu = Boolean(onSignOut || showAlerts || onChangePassword);

  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const hoverTimer = useRef(null);

  const canHover = useMediaQuery(CAN_HOVER);

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus && triggerRef.current) triggerRef.current.focus();
  }, []);

  const cancelHoverClose = useCallback(() => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  }, []);

  /* Opens on hover where hovering exists, and stays open on a click — a
     hover-only menu is unreachable on a phone and awkward from the keyboard,
     so the click path is kept rather than replaced. */
  const onPointerEnter = useCallback(() => {
    if (!canHover || !hasMenu) return;
    cancelHoverClose();
    setOpen(true);
  }, [canHover, hasMenu, cancelHoverClose]);

  const onPointerLeave = useCallback(() => {
    if (!canHover) return;
    cancelHoverClose();
    // Delayed, so crossing the gap between trigger and menu does not dismiss
    // it. Focus is not returned here: the pointer left, the keyboard did not.
    hoverTimer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_DELAY);
  }, [canHover, cancelHoverClose]);

  // A pending close must not fire after the header has gone.
  useEffect(() => cancelHoverClose, [cancelHoverClose]);

  // Esc closes, and a click anywhere outside dismisses — what people expect of
  // a header menu, and it saves putting a scrim over the whole page.
  useEffect(() => {
    if (!open) return undefined;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };

    const onPointerDown = (event) => {
      if (menuRef.current && menuRef.current.contains(event.target)) return;
      if (triggerRef.current && triggerRef.current.contains(event.target)) return;
      setOpen(false);
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open, close]);

  // Move into the menu on open, so it is usable from the keyboard.
  useEffect(() => {
    if (!open) return;
    const first = menuRef.current && menuRef.current.querySelector(MENU_ITEMS);
    if (first) first.focus();
  }, [open]);

  /**
   * The alerts row. "Off" is this app's own preference, not a revoked browser
   * grant — a page cannot revoke its own permission — so turning it back on
   * needs no second prompt.
   */
  function alertsRow() {
    if (!showAlerts) return null;

    if (alerts.blocked) {
      return (
        <button type="button" className="menu-item" disabled>
          <BellIcon off />
          <span className="menu-text">
            Desktop alerts
            <small>Blocked in your browser settings</small>
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        className="menu-item"
        role="menuitemcheckbox"
        aria-checked={alerts.isOn}
        onClick={() => {
          alerts.toggle();
          close();
        }}
      >
        <BellIcon off={!alerts.isOn} />
        <span className="menu-text">
          {alerts.isOn ? 'Turn off desktop alerts' : 'Turn on desktop alerts'}
          <small>
            {alerts.isOn
              ? 'On — notified when this tab is in the background'
              : 'Off — the tab title still flashes on an incoming call'}
          </small>
        </span>
      </button>
    );
  }

  /* The admin's group says what the role is instead of what the line is
     doing. There is no radar and no number, because this console is not
     listening to that number and showing it as though it were would be the
     one piece of the header that lies. */
  const lineBody = (
    <>
      {!isAdmin && line ? <Radar size={32} /> : null}
      <span className="line-text">
        {isAdmin ? (
          <>
            <span className="line-state">Administrator</span>
            <span className="line-role">Read only · no calls</span>
          </>
        ) : (
          <>
            <span className="line-state">{line ? line.label : 'Support line'}</span>
            <span className="line-number">
              {fmtNumberSpaced(supportNumber, '', { preferLandline: true })}
            </span>
          </>
        )}
      </span>
      {hasMenu ? (
        <svg
          className="line-caret"
          viewBox="0 0 24 24"
          width="13"
          height="13"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      ) : null}
    </>
  );

  return (
    <header className="appbar">
      <div className="appbar-heading">
        <h1 className="appbar-title">{title}</h1>
        {subtitle ? <span className="appbar-sub">{subtitle}</span> : null}
      </div>

      <div className="appbar-right">
        {isAdmin || supportNumber ? (
          <div className="line-wrap" onMouseEnter={onPointerEnter} onMouseLeave={onPointerLeave}>
            {hasMenu ? (
              <button
                type="button"
                ref={triggerRef}
                className={`line line-button${isAdmin ? ' line-admin' : line ? ` line-${line.tone}` : ''}${open ? ' line-open' : ''}`}
                title={isAdmin ? 'Administrators read the console; they do not take calls.' : line ? line.hint : undefined}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => (open ? close(false) : setOpen(true))}
              >
                {lineBody}
              </button>
            ) : (
              <div
                className={`line${line ? ` line-${line.tone}` : ''}`}
                title={line ? line.hint : undefined}
              >
                {lineBody}
              </div>
            )}

            {open ? (
              <div className="menu" role="menu" ref={menuRef} aria-label="Account">
                {/* Who is signed in. Typing a username at the gate and never
                    seeing it again would make the field look pointless. */}
                {user ? (
                  <div className="menu-head">
                    <span className="menu-avatar" aria-hidden="true">
                      {user.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="menu-text">
                      {user}
                      <small>Signed in</small>
                    </span>
                  </div>
                ) : null}

                {alertsRow()}

                {onChangePassword ? (
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      close(false);
                      onChangePassword();
                    }}
                  >
                    <KeyIcon />
                    <span className="menu-text">
                      Change password
                      <small>You need your current one</small>
                    </span>
                  </button>
                ) : null}

                {onSignOut ? (
                  <button
                    type="button"
                    className="menu-item menu-item-danger"
                    role="menuitem"
                    onClick={() => {
                      close(false);
                      onSignOut();
                    }}
                  >
                    <SignOutIcon />
                    <span className="menu-text">Sign out</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <span className="line-state">No support number configured</span>
        )}
      </div>
    </header>
  );
}
