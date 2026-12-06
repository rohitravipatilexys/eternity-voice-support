import { NavLink } from 'react-router-dom';

function CallsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L8.1 9.5a16 16 0 0 0 6 6l1.1-1.1a2 2 0 0 1 2.1-.5c.8.3 1.7.5 2.6.6a2 2 0 0 1 1.7 2z" />
    </svg>
  );
}

function HistoryIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15.5 14" />
    </svg>
  );
}

function BookIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      <line x1="9.5" y1="7" x2="15" y2="7" />
    </svg>
  );
}

function UsersIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <path d="M16.5 5.5a3 3 0 0 1 0 5.6M18 20a6 6 0 0 0-2-4.5" />
    </svg>
  );
}

function LogsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 4h16v16H4z" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <polyline points="7 10 12 15 17 10" />
      <path d="M4 20h16" />
    </svg>
  );
}

/* Two apps, one sider. The dealer's three screens are about taking calls;
   the admin's are about reading what happened, so they share only the phone
   book — and even that is a different page. */
const DEALER_ITEMS = [
  { to: '/', end: true, label: 'Calls', Icon: CallsIcon },
  { to: '/calls', end: false, label: 'Call history', Icon: HistoryIcon },
  { to: '/contacts', end: false, label: 'Phone book', Icon: BookIcon },
];

const ADMIN_ITEMS = [
  { to: '/', end: true, label: 'All calls', Icon: CallsIcon },
  { to: '/downloads', end: false, label: 'Downloads', Icon: DownloadIcon },
  { to: '/contacts', end: false, label: 'Phone book', Icon: BookIcon },
  { to: '/users', end: false, label: 'Users', Icon: UsersIcon },
  { to: '/logins', end: false, label: 'Login logs', Icon: LogsIcon },
];

/**
 * The dark sider, from the reference mock-ups.
 *
 * It replaces the header's brand block and the back arrow that used to be the
 * only way off the history page. Those were navigation pretending not to be:
 * two of the three screens could only be reached from a stat card or a menu
 * item, so where you were and where else you could go were never on screen at
 * the same time. A sider says both at once, which is the whole reason Ant
 * Design's Layout puts one there.
 *
 * NavLink rather than Link so the active item comes from the current URL
 * instead of a prop each page has to remember to pass correctly. `end` on the
 * console stops "/" matching every route beneath it.
 */
export default function SideNav({ role = 'dealer' }) {
  const items = role === 'admin' ? ADMIN_ITEMS : DEALER_ITEMS;

  return (
    <aside className="sidenav">
      <NavLink className="nav-brand" to="/">
        <span className="nav-logo" aria-hidden="true">
          e
        </span>
        <span className="nav-brand-text">
          Eternity
          <small>{role === 'admin' ? 'Administration' : 'Support Console'}</small>
        </span>
      </NavLink>

      <nav aria-label="Sections">
        <ul className="nav-list">
          {items.map(({ to, end, label, Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) => `nav-item${isActive ? ' nav-item-on' : ''}`}
                /* The label is hidden below 600px, where the strip only has
                   room for the icons. A hidden span is out of the
                   accessibility tree too, so the name has to come from here
                   or the nav becomes three unlabelled buttons. */
                aria-label={label}
                title={label}
              >
                <Icon />
                <span className="nav-label">{label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}
