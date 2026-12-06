import { Navigate, Route, Routes } from 'react-router-dom';
import LoginGate from './components/LoginGate.tsx';
import Console from './pages/Console.tsx';
import CallsPage from './pages/CallsPage.tsx';
import ContactsPage from './pages/ContactsPage.tsx';
import AdminCallsPage from './pages/AdminCallsPage.tsx';
import AdminContactsPage from './pages/AdminContactsPage.tsx';
import LoginLogsPage from './pages/LoginLogsPage.tsx';
import UsersPage from './pages/UsersPage.tsx';
import DownloadsPage from './pages/DownloadsPage.tsx';
import { PlivoProvider } from './lib/PlivoProvider.tsx';
import { ContactsProvider } from './lib/ContactsProvider.tsx';
import { useSession } from './lib/useSession.ts';

export default function App() {
  const { creds, checking, signIn, signOut } = useSession();

  // Blank while the cookie is being checked — flashing the login screen at
  // someone who is already signed in is worse than a beat of nothing.
  if (checking) return null;

  if (!creds) return <LoginGate onSignIn={signIn} />;

  /**
   * Two applications behind one sign-in, chosen by the role the server put on
   * the session.
   *
   * The routes are separate rather than one set with guards inside each page:
   * an admin typing /calls lands on their own screen instead of an agent page
   * that has quietly disabled half of itself. It is also the reason the admin
   * tree has no <PlivoProvider> — the role is given no SIP credentials, so
   * there is nothing for it to register, and leaving the provider out means
   * that is structurally true rather than a check somebody could forget.
   *
   * None of this is the security boundary. That is on the server, where every
   * route an agent owns refuses an admin session and vice versa; this is just
   * the navigation agreeing with it.
   */
  if (creds.role === 'admin') {
    return (
      <ContactsProvider onUnauthorised={signOut}>
        <Routes>
          <Route path="/" element={<AdminCallsPage creds={creds} onSignOut={signOut} />} />
          <Route path="/downloads" element={<DownloadsPage creds={creds} onSignOut={signOut} />} />
          <Route path="/contacts" element={<AdminContactsPage creds={creds} onSignOut={signOut} />} />
          <Route path="/users" element={<UsersPage creds={creds} onSignOut={signOut} />} />
          <Route path="/logins" element={<LoginLogsPage creds={creds} onSignOut={signOut} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ContactsProvider>
    );
  }

  /* The provider sits OUTSIDE <Routes> deliberately. Inside, navigating to the
     history page would unmount it and log the browser out of Plivo, so calls
     would stop ringing the moment the agent looked at the history. */
  /* The phone book wraps the registration rather than the other way round:
     nothing in it depends on Plivo, and the calls table wants a name for a
     number whether or not the browser is registered. */
  return (
    <ContactsProvider onUnauthorised={signOut}>
      <PlivoProvider creds={creds} onUnauthorised={signOut}>
        <Routes>
          <Route path="/" element={<Console creds={creds} onSignOut={signOut} />} />
          <Route path="/calls" element={<CallsPage creds={creds} onSignOut={signOut} />} />
          <Route path="/contacts" element={<ContactsPage creds={creds} onSignOut={signOut} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </PlivoProvider>
    </ContactsProvider>
  );
}
