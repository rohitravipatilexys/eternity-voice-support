import { useCallback, useEffect, useState } from 'react';
import type { SessionCredentials } from '../../../shared/contracts.ts';
import { api } from './api.ts';

/**
 * Who is signed in, and the Plivo credentials that come with it.
 *
 * On mount this asks the server whether the cookie is still good. That is what
 * stops a refresh from throwing an agent back to the login screen — the bug the
 * PHP build had until GET /api/session was added.
 */
export function useSession() {
  const [creds, setCreds] = useState<SessionCredentials | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api
      .getSession()
      .then((body) => {
        if (!cancelled && body) setCreds(body);
      })
      .catch(() => {
        /* 401 just means "show the login screen" */
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    const body = await api.signIn(username, password);
    setCreds(body);
    return body;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.signOut();
    } finally {
      // Drop the credentials either way; a failed logout call must not leave
      // the console looking signed in.
      setCreds(null);
    }
  }, []);

  return { creds, checking, signIn, signOut };
}
