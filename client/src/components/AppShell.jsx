import { useState } from 'react';
import SideNav from './SideNav.jsx';
import AppBar from './AppBar.jsx';
import ChangePasswordDialog from './ChangePasswordDialog.jsx';
import { LiveCallBanners } from './CallBanners.jsx';

/**
 * Ant Design's Layout: a fixed sider, a header over the content column, and
 * the page itself below it.
 *
 * Every signed-in screen is this shape, so the sider, the bar and the call
 * bands are assembled once here. Each page used to repeat all three, which is
 * how the history page ended up with a different header from the console —
 * same component, different props, nobody's fault, and exactly the kind of
 * drift a shell removes.
 *
 * The call bands stay inside the shell rather than above the router: they
 * belong in the content column, lined up with the cards underneath them.
 */
export default function AppShell({
  title,
  subtitle,
  creds,
  registration,
  alerts,
  onSignOut,
  contentClass = '',
  children,
}) {
  const role = (creds && creds.role) || 'dealer';

  /* Here rather than in each page: changing your password is an account
     action, it belongs to the header, and the header is the shell's. */
  const [changingPassword, setChangingPassword] = useState(false);

  return (
    <div className="shell">
      <SideNav role={role} />
      <div className="shell-main">
        <AppBar
          title={title}
          subtitle={subtitle}
          role={role}
          supportNumber={creds.supportNumber}
          registration={registration}
          alerts={alerts}
          user={creds.signedInAs}
          onChangePassword={() => setChangingPassword(true)}
          onSignOut={onSignOut}
        />

        {/* No call bands for an admin: the role holds no registration, so
            nothing can ring here. */}
        {role === 'admin' ? null : <LiveCallBanners />}

        <main className={`content${contentClass ? ` ${contentClass}` : ''}`}>{children}</main>
      </div>

      {changingPassword ? (
        <ChangePasswordDialog onClose={() => setChangingPassword(false)} />
      ) : null}
    </div>
  );
}
