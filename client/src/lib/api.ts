/** Thin wrapper over the server API. Same routes as the PHP build, no .php. */
import type {
  CallRecord, Contact, ContactFields, ContactEntry, DownloadArchive, DownloadEstimate,
  LoginEntry, PhoneLineAction, PhoneLineState, SessionCredentials, UserSummary,
} from '../../../shared/contracts.ts';

interface ApiError extends Error {
  status?: number;
  details?: string[] | null;
}

/** Throws an Error carrying .status so callers can tell 401 from a real fault. */
async function request<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
  });

  let body = null;
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    body = await res.json().catch(() => null);
  }

  if (!res.ok) {
    const err: ApiError = new Error((body && body.error) || `Request failed (${res.status})`);
    err.status = res.status;
    /* Some endpoints report every problem they found, not just the first. The
       message stays the first one so existing callers are unaffected; a form
       that wants to show them all reads this. */
    err.details = (body && Array.isArray(body.errors) && body.errors) || null;
    throw err;
  }
  return body;
}

const json = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  /** Resolves with credentials when a session is live, rejects with 401 otherwise. */
  getSession: () => request<SessionCredentials>('/api/session'),
  signIn: (username: string, password: string) => request<SessionCredentials>('/api/session', json({ username, password })),
  signOut: () => request('/api/logout', { method: 'POST' }),

  listCalls: (since = '') =>
    request<{ calls: CallRecord[] }>(since ? `/api/calls?since=${encodeURIComponent(since)}` : '/api/calls'),
  phoneLine: (tabId: string, action: PhoneLineAction, busy = false) =>
    request<{ state: PhoneLineState; leaseMs: number }>('/api/phone-line', { ...json({ tabId, action, busy }), signal: AbortSignal.timeout(4000) }),
  /**
   * keepalive so a refresh or tab close still delivers the release after the
   * document starts going away. A second release for the same tab is a no-op.
   */
  releasePhoneLine: (tabId) => {
    try {
      fetch('/api/phone-line', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tabId, action: 'release', busy: false }),
      }).catch(() => {});
    } catch {
      /* the page is already going away */
    }
  },
  setCallStatus: (uuid, status) => request('/api/call-status', json({ uuid, status })),

  listContacts: () => request<{ contacts: Contact[] }>('/api/contacts'),
  createContact: (contact: ContactFields) => request<{ contact: Contact }>('/api/contacts', json(contact)),
  updateContact: (id: string, contact: ContactFields) =>
    request<{ contact: Contact }>(`/api/contacts/${encodeURIComponent(id)}`, { ...json(contact), method: 'PUT' }),
  deleteContact: (id) =>
    request(`/api/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /** Any signed-in account can change its own. */
  changePassword: (current, next) => request('/api/password', json({ current, next })),

  /* Admin only; an agent session gets 403 from all of these. */
  users: () => request<{ users: UserSummary[]; minLength: number }>('/api/users'),
  setUserPassword: (id, next) =>
    request<{ user: UserSummary }>(`/api/users/${encodeURIComponent(id)}/password`, json({ next })),
  unlockUser: (id) => request(`/api/users/${encodeURIComponent(id)}/unlock`, { method: 'POST' }),

  loginLogs: () => request<{ entries: LoginEntry[] }>('/api/login-logs'),
  contactLog: () => request<{ entries: ContactEntry[] }>('/api/contact-log'),

  /* Downloads. The month rule, the size estimate and the free-space check all
     live on the server; these three only carry the answer back. */
  downloadsEstimate: (from, to) => request<DownloadEstimate>('/api/downloads/estimate', json({ from, to })),
  createDownload: (from, to) => request<DownloadArchive>('/api/downloads', json({ from, to })),

  /** Plain <a href> targets: the browser downloads these itself. */
  callListUrl: (from, to) =>
    `/api/downloads/calls.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  downloadUrl: (id) => `/api/downloads/${encodeURIComponent(id)}`,

  health: () => request<{ dashboardPasswordSet: boolean; endpointConfigured: boolean }>('/api/health'),

  /** URL the <audio> element points at; the server proxies it from Plivo. */
  recordingUrl: (uuid) => `/api/recording?uuid=${encodeURIComponent(uuid)}`,
};
