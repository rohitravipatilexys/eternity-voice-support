import { listContacts, getContact, createContact, updateContact, deleteContact } from '../contacts.ts';
import { logContactChange, listContactChanges, describeEdit } from '../logs.ts';
import { createApiRouter } from './api-router.ts';
import { requireSignedIn, requireAdmin, requireAgent } from './session-guards.ts';

export const contactsRouter = createApiRouter();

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

contactsRouter.get('/contacts', requireSignedIn, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ contacts: await listContacts() });
});

contactsRouter.post('/contacts', requireAgent, async (req, res) => {
  const result = await createContact(req.body || {});
  if (result.errors.length) return saveFailed(res, result);
  logContactChange({ user: req.session.user, action: 'added', contact: result.contact, detail: 'added' });
  res.status(201).json({ contact: result.contact });
});

contactsRouter.put('/contacts/:id', requireAgent, async (req, res) => {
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

contactsRouter.delete('/contacts/:id', requireAgent, async (req, res) => {
  const id = String(req.params.id || '');
  const before = await getContact(id);
  const removed = await deleteContact(id);
  if (!removed) return res.status(404).json({ error: 'No such contact.' });
  logContactChange({ user: req.session.user, action: 'removed', contact: before, detail: 'removed' });
  res.json({ ok: true });
});

contactsRouter.get('/contact-log', requireAdmin, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ entries: await listContactChanges() });
});
