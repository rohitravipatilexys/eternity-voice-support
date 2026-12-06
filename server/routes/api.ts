import { config, configSources, baseUrl } from '../config.ts';
import { listCalls, getCall, applyCallEvent, countCalls, now } from '../store.ts';
import { updatePhoneLine, LEASE_MS } from '../phone-line.ts';
import { countContacts } from '../contacts.ts';
import { fetchRecording, sendRange, recordingExtension } from '../recordings.ts';
import { countUsers } from '../users.ts';
import { listLogins } from '../logs.ts';
import { createApiRouter } from './api-router.ts';
import { accountsRouter } from './accounts.ts';
import { contactsRouter } from './contacts.ts';
import { downloadsRouter } from './downloads.ts';
import { requireSignedIn, requireAdmin, requireAgent } from './session-guards.ts';

export const apiRouter = createApiRouter();
apiRouter.use(accountsRouter);
apiRouter.use(downloadsRouter);
apiRouter.use(contactsRouter);

/* -------------------------------------------------------------- calls */

apiRouter.post('/phone-line', requireAgent, (req, res) => {
  const { tabId, action, busy } = req.body || {};
  if (typeof tabId !== 'string' || !/^[a-f0-9-]{36}$/.test(tabId)
      || !['claim', 'watch', 'takeover', 'release'].includes(action)) {
    return res.status(400).json({ error: 'Invalid phone line request.' });
  }
  const state = updatePhoneLine(req.sessionID + ':' + tabId, action, busy === true);
  res.json({ state, leaseMs: LEASE_MS });
});

apiRouter.get('/calls', requireSignedIn, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const since = typeof req.query.since === 'string' ? req.query.since : '';
  res.json({ calls: await listCalls(Infinity, since) });
});

apiRouter.post('/call-status', requireAgent, async (req, res) => {
  const uuid = String((req.body && req.body.uuid) || '');
  const status = String((req.body && req.body.status) || '');

  if (!['in-progress', 'completed', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'bad status' });
  }
  if (uuid === '') return res.status(400).json({ error: 'missing uuid' });

  /*
   * The browser reports on the leg Plivo rang in the browser, and that leg has
   * its own CallUUID — not the UUID of the call the webhooks recorded. Creating
   * a row from it produced a phantom "Unknown / Unknown" duplicate of a call
   * that was already in the history, with no numbers, no cause and no duration,
   * which then counted towards the Handled total. An unknown UUID is ignored.
   */
  const applied = await applyCallEvent(uuid, {
    type: 'browser',
    status: status as 'in-progress' | 'completed' | 'rejected',
    at: now(),
  });
  res.json({ ok: true, applied });
});

/* -------------------------------------------------------- admin only */

apiRouter.get('/login-logs', requireAdmin, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ entries: await listLogins() });
});

/* ---------------------------------------------------------- recording */

/**
 * Streams a recording to a signed-in user.
 *
 * Plivo's recording URLs need HTTP Basic auth with the account credentials.
 * Linking to them straight from the console would either not play at all or
 * push those credentials into the browser, so this fetches server-side and
 * relays the audio. The account credentials never leave the server.
 *
 * The fetching, the cache behind it and the Range handling all moved to
 * recordings.ts when the Downloads page needed the same bytes — two copies of
 * the Plivo host check would have been one too many.
 */
apiRouter.get('/recording', requireSignedIn, async (req, res) => {
  const uuid = String(req.query.uuid || '');
  if (uuid === '') return res.status(400).json({ error: 'missing uuid' });

  const call = await getCall(uuid);
  if (!call || !call.recordingUrl) {
    return res.status(404).json({ error: 'No recording for that call.' });
  }

  let audio;
  try {
    audio = await fetchRecording(call);
  } catch (err) {
    return res.status(err.status || 502).json({
      error: err.message || 'Could not fetch the recording.',
      detail: err.detail || null,
    });
  }

  const safeName = uuid.replace(/[^A-Za-z0-9_-]/g, '');
  res.set('Content-Type', audio.type);
  res.set('Content-Disposition', `inline; filename="call-${safeName}.${recordingExtension()}"`);
  res.set('Cache-Control', 'private, max-age=600');

  return sendRange(req, res, audio.body);
});

/* ------------------------------------------------------------- health */

/** No auth: this is what you hit before Plivo is wired up at all. */
apiRouter.get('/health', async (req, res) => {
  const root = baseUrl(req);
  res.json({
    ok: true,
    app: 'node',
    nodeVersion: process.version,
    configSources: configSources(),
    phpConfigFound: config.phpConfigFound,
    phpConfigPath: config.phpConfigPath,
    endpointConfigured: Boolean(config.endpointUsername && config.endpointPassword),
    dashboardPasswordSet: Boolean(config.dashboardPassword),
    accounts: await countUsers(),
    supportNumber: config.number || null,
    recordingEnabled: config.recordCalls,
    baseUrl: root,
    answerUrl: `${root}/plivo/answer`,
    outboundUrl: `${root}/plivo/outbound`,
    hangupUrl: `${root}/plivo/hangup`,
    dataFile: config.dataFile,
    storedCalls: await countCalls(),
    contactsFile: config.contactsFile,
    storedContacts: await countContacts(),
  });
});
