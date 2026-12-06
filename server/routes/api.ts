import type { CallRecord } from '../../shared/contracts.ts';
import { config, configSources, baseUrl } from '../config.ts';
import { listCalls, getCall, patchCall, countCalls, now } from '../store.ts';
import { updatePhoneLine, LEASE_MS } from '../phone-line.ts';
import {
  listContacts,
  getContact,
  createContact,
  updateContact,
  deleteContact,
  countContacts,
} from '../contacts.ts';
import { fetchRecording, sendRange, recordingExtension } from '../recordings.ts';
import { countUsers } from '../users.ts';
import {
  listLogins,
  logContactChange,
  listContactChanges,
  describeEdit,
} from '../logs.ts';
import { createApiRouter } from './api-router.ts';
import { accountsRouter } from './accounts.ts';
import { downloadsRouter } from './downloads.ts';
import { requireAgent, requireAdmin, requireDealer } from './session-guards.ts';

export const apiRouter = createApiRouter();
apiRouter.use(accountsRouter);
apiRouter.use(downloadsRouter);

/* -------------------------------------------------------------- calls */

apiRouter.post('/phone-line', requireDealer, (req, res) => {
  const { tabId, action, busy } = req.body || {};
  if (typeof tabId !== 'string' || !/^[a-f0-9-]{36}$/.test(tabId)
      || !['claim', 'watch', 'takeover', 'release'].includes(action)) {
    return res.status(400).json({ error: 'Invalid phone line request.' });
  }
  const state = updatePhoneLine(req.sessionID + ':' + tabId, action, busy === true);
  res.json({ state, leaseMs: LEASE_MS });
});

apiRouter.get('/calls', requireAgent, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const since = typeof req.query.since === 'string' ? req.query.since : '';
  res.json({ calls: await listCalls(Infinity, since) });
});

apiRouter.post('/call-status', requireDealer, async (req, res) => {
  const uuid = String((req.body && req.body.uuid) || '');
  const status = String((req.body && req.body.status) || '');

  if (!['in-progress', 'completed', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'bad status' });
  }
  if (uuid === '') return res.status(400).json({ error: 'missing uuid' });

  const patch: Partial<CallRecord> = { status };
  if (status === 'in-progress') patch.answeredAt = now();
  else patch.endedAt = now();

  /*
   * patchCall, not upsertCall: this must never create a record.
   *
   * The browser reports on the leg Plivo rang in the browser, and that leg has
   * its own CallUUID — not the UUID of the call the webhooks recorded. Creating
   * a row from it produced a phantom "Unknown / Unknown" duplicate of a call
   * that was already in the history, with no numbers, no cause and no duration,
   * which then counted towards the Handled total.
   *
   * Dropping an unknown UUID loses nothing: the webhooks are the source of
   * truth for every field, and this call only ever refined a status they had
   * already written.
   */
  const applied = await patchCall(uuid, patch);
  res.json({ ok: true, applied });
});

/* ----------------------------------------------------------- contacts */

/**
 * The phone book.
 *
 * Validation lives in contacts.ts rather than here, because the duplicate
 * check has to run against the same snapshot the write lands on — doing it in
 * the route would leave a window where two requests both see no clash.
 *
 * Errors come back as a list as well as a message: a form with two mistakes in
 * it should not have to be submitted twice to learn about both.
 */
function saveFailed(res, result) {
  if (result.missing) return res.status(404).json({ error: 'No such contact.' });
  const duplicate = result.errors.some((text) => text.includes('already has that number'));
  return res.status(duplicate ? 409 : 400).json({
    error: result.errors[0],
    errors: result.errors,
  });
}

apiRouter.get('/contacts', requireAgent, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ contacts: await listContacts() });
});

apiRouter.post('/contacts', requireDealer, async (req, res) => {
  const result = await createContact(req.body || {});
  if (result.errors.length) return saveFailed(res, result);
  logContactChange({ user: req.session.user, action: 'added', contact: result.contact, detail: 'added' });
  res.status(201).json({ contact: result.contact });
});

apiRouter.put('/contacts/:id', requireDealer, async (req, res) => {
  const id = String(req.params.id || '');
  /* Read it first: the change history says WHAT changed, and that cannot be
     worked out from the version that replaced it. */
  const before = await getContact(id);
  const result = await updateContact(id, req.body || {});
  if (result.errors.length) return saveFailed(res, result);
  logContactChange({
    user: req.session.user,
    action: 'edited',
    contact: result.contact,
    detail: before ? describeEdit(before, result.contact) : 'edited',
  });
  res.json({ contact: result.contact });
});

apiRouter.delete('/contacts/:id', requireDealer, async (req, res) => {
  const id = String(req.params.id || '');
  const before = await getContact(id);
  const removed = await deleteContact(id);
  if (!removed) return res.status(404).json({ error: 'No such contact.' });
  logContactChange({ user: req.session.user, action: 'removed', contact: before, detail: 'removed' });
  res.json({ ok: true });
});

/* -------------------------------------------------------- admin only */

apiRouter.get('/login-logs', requireAdmin, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ entries: await listLogins() });
});

apiRouter.get('/contact-log', requireAdmin, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ entries: await listContactChanges() });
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
apiRouter.get('/recording', requireAgent, async (req, res) => {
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
