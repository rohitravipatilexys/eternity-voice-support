import { useEffect, useRef } from 'react';
import AppShell from '../components/AppShell.tsx';
import Stats from '../components/Stats.tsx';
import DialLauncher from '../components/DialLauncher.tsx';
import DialCard from '../components/DialCard.tsx';
import ContactsPanel from '../components/ContactsPanel.tsx';
import RecentActivity from '../components/RecentActivity.tsx';
import { useCalls } from '../lib/useCalls.ts';
import { usePlivoContext } from '../lib/PlivoProvider.tsx';
import { countBuckets } from '../lib/call-filter.ts';

/** The live console: dialler, recent calls, and the phone book. */
export default function Console({ creds, onSignOut }) {
  const { plivo, alerts, callVersion, countryCode } = usePlivoContext();

  const { calls, updatedAt, refresh } = useCalls({
    enabled: true,
    intervalMs: 2000,
    onUnauthorised: onSignOut,
  });

  // callVersion lives on the provider, which outlives this page. A new
  // refresh identity must not refetch unless the counter actually moved.
  const seenVersion = useRef(callVersion);
  useEffect(() => {
    if (seenVersion.current === callVersion) return;
    seenVersion.current = callVersion;
    refresh();
  });

  const counts = countBuckets(calls);

  async function handleSignOut() {
    // Clearing creds runs usePlivo's cleanup, which unregisters the browser.
    await onSignOut();
  }

  return (
    <>
      {/* has-fab keeps the floating call button off the last row. */}
      <AppShell
        title="Calls"
        creds={creds}
        registration={plivo.registration}
        alerts={alerts}
        onSignOut={handleSignOut}
        contentClass="has-fab"
      >
        <Stats counts={counts} />

        <div className="cols3">
          <DialCard
            countryCode={countryCode}
            busy={plivo.busy}
            dialing={plivo.dialing}
            hint={plivo.hint}
            onDial={plivo.dial}
            onClearHint={plivo.clearHint}
          />

          <div className="cols3-main">
            <RecentActivity calls={calls} updatedAt={updatedAt} countryCode={countryCode} />
          </div>

          <ContactsPanel countryCode={countryCode} busy={plivo.busy} onDial={plivo.dial} />
        </div>
      </AppShell>

      <DialLauncher
        busy={plivo.busy}
        countryCode={countryCode}
        dialing={plivo.dialing}
        hint={plivo.hint}
        onDial={plivo.dial}
        onClearHint={plivo.clearHint}
      />
    </>
  );
}
