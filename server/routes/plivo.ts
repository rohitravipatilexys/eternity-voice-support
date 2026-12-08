/**
 * Plivo webhooks — the Node equivalents of the PHP build's /plivo/*.php.
 *
 * URLs drop the .php extension:
 *   /plivo/answer        (Answer URL for the inbound application)
 *   /plivo/outbound      (Answer URL for the outbound application)
 *   /plivo/hangup        (Hangup URL on both)
 *   /plivo/dial-done     \ referenced by the XML this app returns,
 *   /plivo/dial-events   / not configured in the Plivo console
 *   /plivo/recording     (recording callback, likewise)
 *
 * The server verifies Plivo's V3 signature before dispatching these routes.
 */
import { Router } from 'express';
import { config, baseUrl } from '../config.ts';
import { applyCallEvent, now } from '../store.ts';
import {
  xe,
  sendXml,
  speakResponse,
  destinationOf,
  normaliseSipTarget,
  recordXml,
  dialOpen,
} from '../plivo-xml.ts';

export const plivoRouter = Router();

/** Plivo can be configured to POST or GET, so merge both. */
function params(req) {
  return { ...req.query, ...req.body };
}

/* ------------------------------------------------------------- inbound */

/**
 * Someone dialled the support number. Log it so it appears in the console,
 * then tell Plivo to ring the browser endpoint the agent is registered as.
 */
async function answer(req, res) {
  const p = params(req);
  const uuid = p.CallUUID || null;
  const from = p.From || 'unknown';
  const to = p.To || config.number || '';

  await applyCallEvent(uuid, {
    type: 'start',
    at: now(),
    from,
    to,
    direction: p.Direction || 'inbound',
    status: 'ringing',
    answeredAt: null,
  });

  const endpoint = String(config.endpointUsername || '').trim();
  if (endpoint === '') {
    return sendXml(res, speakResponse('No agent endpoint is configured on the server.'));
  }

  /* callerId carries the customer's number through, so the agent sees who is
     calling.

     Nothing follows </Dial> any more. The "all our agents are busy"
     announcement used to sit here, and Plivo plays whatever follows a <Dial>
     once the dial ends — for ANY reason. So a customer who had just finished
     talking to an agent heard "sorry, all our agents are busy" the moment
     the agent hung up, as did one whose call was declined. The announcement
     now lives in dialDone, which knows how the dial actually ended. */
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Response>\n' +
    recordXml(req, uuid) +
    dialOpen(req, from, true) +
    `    <User>sip:${xe(endpoint)}@phone.plivo.com</User>\n` +
    '  </Dial>\n' +
    '</Response>';

  sendXml(res, xml);
}

/* ------------------------------------------------------------ outbound */

/**
 * Answer URL for calls the BROWSER places (endpoint -> somewhere).
 *
 * Plivo does not connect the two sides directly — it fetches the answer URL of
 * the application attached to the calling endpoint and does whatever that XML
 * says. So this reads the destination Plivo passes through and returns the
 * matching <Dial>.
 */
async function outbound(req, res) {
  const p = params(req);
  const uuid = p.CallUUID || null;
  const from = p.From || 'dashboard';
  const raw = destinationOf(p);

  // Normalise FIRST, so a self-test keyword is recognised whether it arrives
  // as "test" or as "sip:test@phone.plivo.com" — the Browser SDK sends the
  // latter.
  const parsed = normaliseSipTarget(raw);
  const probe =
    parsed && parsed.type === 'sip' ? parsed.value.toLowerCase() : String(raw).trim().toLowerCase();

  /**
   * Self-test mode: dial "test" or "echo" and Plivo just talks back.
   *
   * Needs no second endpoint, no softphone and no phone number — it proves the
   * whole browser call path (mic permission, WebRTC, audio out) with nothing
   * but a tunnel in place. "echo" also records you and plays it back, which
   * confirms the microphone is actually capturing.
   */
  if (probe === 'test' || probe === 'echo') {
    const at = now();
    await applyCallEvent(uuid, {
      type: 'start',
      at,
      from,
      to: probe,
      direction: 'outbound',
      status: 'in-progress',
      answeredAt: at,
    });

    let xml =
      '<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n' +
      '  <Speak language="en-GB" voice="WOMAN">Hello. This is the Eternity support console test call. ' +
      'Your browser audio is working correctly.</Speak>\n';

    if (probe === 'echo') {
      xml +=
        '  <Speak language="en-GB" voice="WOMAN">Please say something after the beep, ' +
        'and I will play it back to you.</Speak>\n' +
        '  <Record maxLength="10" playBeep="true" redirect="false"' +
        ` action="${xe(`${baseUrl(req)}/plivo/dial-done`)}" />\n` +
        '  <Speak language="en-GB" voice="WOMAN">Thank you. Goodbye.</Speak>\n';
    }

    xml += '</Response>';
    return sendXml(res, xml);
  }

  await applyCallEvent(uuid, {
    type: 'start',
    at: now(),
    from,
    to: raw !== '' ? raw : 'unknown',
    direction: 'outbound',
    status: 'ringing',
    answeredAt: null,
  });

  if (parsed === null) {
    return sendXml(res, speakResponse('No destination was supplied for this call.'));
  }

  const callerId = config.number || 'Eternity Support';
  let xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Response>\n' +
    recordXml(req, uuid) +
    dialOpen(req, callerId);

  xml +=
    parsed.type === 'sip'
      ? `    <User>sip:${xe(parsed.value)}@phone.plivo.com</User>\n`
      : `    <Number>${xe(parsed.value)}</Number>\n`;

  xml += '  </Dial>\n</Response>';
  sendXml(res, xml);
}

/* -------------------------------------------------------------- events */

/** Final state, duration and hangup cause. The status is chosen on the row being written. */
async function hangup(req, res) {
  const p = params(req);
  const uuid = p.CallUUID || null;
  let durationSec = null;
  if (p.Duration !== undefined && p.Duration !== '') {
    const parsed = parseInt(p.Duration, 10);
    durationSec = Number.isFinite(parsed) ? parsed : null;
  }

  await applyCallEvent(uuid, {
    type: 'hangup',
    at: now(),
    cause: p.HangupCauseName || p.HangupCause || null,
    durationSec,
  });
  res.sendStatus(200);
}

const DIAL_OUTCOMES = new Set(['completed', 'no-answer', 'busy', 'failed', 'cancel', 'cancelled']);

/** Plivo's dial result, or `failed` when the status is not one this console stores. */
function dialOutcome(raw) {
  const status = String(raw || '').trim().toLowerCase();
  if (status === '') return 'no-answer';
  return DIAL_OUTCOMES.has(status) ? status : 'failed';
}

/**
 * Fires once the dial finishes: completed, no-answer, busy or failed.
 *
 * The inbound <Dial> redirects here, so what this returns is the remainder
 * of the caller's call. A dial that connected is a finished conversation and
 * must end in silence; only a call nobody took gets the announcement.
 *
 * Outbound and the self-test <Record> also post here with redirect="false",
 * where Plivo discards whatever comes back. Returning XML is harmless for
 * them, and the agent never hears a line written for customers.
 */
async function dialDone(req, res) {
  const p = params(req);
  const outcome = dialOutcome(p.DialStatus);

  await applyCallEvent(p.CallUUID || null, {
    type: 'dial-status',
    at: now(),
    status: outcome,
  });

  /* Logged because the status is the only record of HOW a call failed.
     The caller is told the same thing either way, deliberately, but an
     operator reading the log should still be able to tell a declined call
     from one that rang out, and both from an endpoint never registered. */
  console.log(`[plivo] dial finished DialStatus=${JSON.stringify(p.DialStatus ?? null)} -> ${outcome}`);

  if (outcome === 'completed') {
    return sendXml(res, '<?xml version="1.0" encoding="UTF-8"?>\n<Response/>');
  }

  /* One sentence for every way a call can go unanswered, saying only what
     is true of all of them. "All our agents are busy" claimed a specific
     reason and it was the wrong one nearly every time: one agent declining
     is not every agent being busy, and neither is an empty desk or a
     closed browser tab.

     Declined and rang-out sound identical on purpose. If they did not, a
     caller could work out that somebody saw their number and chose not to
     pick up, which is a worse thing to learn than a vague apology. */
  return sendXml(
    res,
    speakResponse("Sorry, we're unable to take your call right now. Please call back later."),
  );
}

/** Per-leg events while the dial is ringing. Marks the call answered. */
async function dialEvents(req, res) {
  const p = params(req);
  const uuid = p.CallUUID || p.ParentCallUUID || null;
  const event = p.Event || p.DialAction || '';
  if (event === 'DialAnswer' || event === 'answer') {
    await applyCallEvent(uuid, { type: 'answer', at: now() });
  }
  res.sendStatus(200);
}

/**
 * Recording callback. Plivo POSTs here once the file is ready, which is AFTER
 * the call ended — so the row already exists and we are only filling in the
 * file. ?uuid= is what we control; the body fields are fallbacks in case Plivo
 * starts sending them.
 */
async function recording(req, res) {
  const p = params(req);
  const uuid = req.query.uuid || p.CallUUID || p.call_uuid || null;
  const url = p.RecordUrl || p.record_url || null;
  const id = p.RecordingID || p.recording_id || null;

  let seconds = null;
  if (p.RecordingDuration !== undefined && p.RecordingDuration !== '') {
    seconds = parseInt(p.RecordingDuration, 10);
  } else if (p.RecordingDurationMs !== undefined && p.RecordingDurationMs !== '') {
    seconds = Math.round(parseInt(p.RecordingDurationMs, 10) / 1000);
  }
  // Duration comes through as -1 on the first notification for a session
  // recording; the real value arrives with the final callback.
  if (seconds !== null && (!Number.isFinite(seconds) || seconds < 0)) seconds = null;

  if (uuid && url) {
    await applyCallEvent(String(uuid), {
      type: 'recording',
      at: now(),
      url: String(url),
      id: id ? String(id) : null,
      seconds,
    });
    console.log(`[recording] stored for call ${uuid} (${seconds ?? '?'}s)`);
  } else {
    console.warn('[recording] callback missing uuid or RecordUrl:', JSON.stringify(p));
  }

  res.sendStatus(200);
}

/* Accept signed GET and POST on every hook, as supported by Plivo. */
const both = (path, handler) => {
  const handle = (req, res, next) => handler(req, res).catch(next);
  plivoRouter.get(path, handle);
  plivoRouter.post(path, handle);
};

both('/answer', answer);
both('/outbound', outbound);
both('/hangup', hangup);
both('/dial-done', dialDone);
both('/dial-events', dialEvents);
both('/recording', recording);
