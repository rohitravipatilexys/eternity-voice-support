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
 * None of these are authenticated: Plivo calls them, not a signed-in agent.
 * Signature validation is the right hardening step here and is noted in the
 * README; it is not in place yet, exactly as in the PHP build.
 */
import { Router } from 'express';
import { config, baseUrl } from '../config.js';
import { upsertCall, getCall, now } from '../store.js';
import {
  xe,
  sendXml,
  speakResponse,
  destinationOf,
  normaliseSipTarget,
  recordXml,
  dialOpen,
} from '../plivo-xml.js';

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

  await upsertCall(uuid, {
    from,
    to,
    direction: p.Direction || 'inbound',
    status: 'ringing',
  });

  const endpoint = String(config.endpointUsername || '').trim();
  if (endpoint === '') {
    return sendXml(res, speakResponse('No agent endpoint is configured on the server.'));
  }

  // callerId carries the customer's number through, so the agent sees who is calling.
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Response>\n' +
    recordXml(req, uuid) +
    dialOpen(req, from) +
    `    <User>sip:${xe(endpoint)}@phone.plivo.com</User>\n` +
    '  </Dial>\n' +
    '  <Speak language="en-GB" voice="WOMAN">Sorry, all our agents are busy at the moment. ' +
    'Please call back later.</Speak>\n' +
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
    await upsertCall(uuid, {
      from,
      to: probe,
      direction: 'outbound',
      status: 'in-progress',
      answeredAt: now(),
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

  await upsertCall(uuid, {
    from,
    to: raw !== '' ? raw : 'unknown',
    direction: 'outbound',
    status: 'ringing',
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

/** Final state, duration and hangup cause. */
async function hangup(req, res) {
  const p = params(req);
  const uuid = p.CallUUID || null;
  const existing = await getCall(uuid);

  let status;
  if (existing === null) status = 'missed';
  else if (existing.answeredAt) status = 'completed';
  else status = existing.status || 'missed';

  const patch = {
    status,
    endedAt: now(),
    hangupCause: p.HangupCauseName || p.HangupCause || null,
  };
  if (p.Duration !== undefined && p.Duration !== '') {
    patch.durationSec = parseInt(p.Duration, 10) || 0;
  }

  await upsertCall(uuid, patch);
  res.sendStatus(200);
}

/** Fires once the dial finishes: completed, no-answer, busy or failed. */
async function dialDone(req, res) {
  const p = params(req);
  const dialStatus = String(p.DialStatus || 'no-answer');
  await upsertCall(p.CallUUID || null, {
    status: dialStatus === 'completed' ? 'completed' : dialStatus,
    endedAt: now(),
  });
  res.sendStatus(200);
}

/** Per-leg events while the dial is ringing. Marks the call answered. */
async function dialEvents(req, res) {
  const p = params(req);
  const uuid = p.CallUUID || p.ParentCallUUID || null;
  const event = p.Event || p.DialAction || '';
  if (event === 'DialAnswer' || event === 'answer') {
    await upsertCall(uuid, { status: 'in-progress', answeredAt: now() });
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
    const patch = { recordingUrl: String(url), recordingId: id ? String(id) : null };
    if (seconds !== null) patch.recordingSeconds = seconds;
    await upsertCall(String(uuid), patch);
    console.log(`[recording] stored for call ${uuid} (${seconds ?? '?'}s)`);
  } else {
    console.warn('[recording] callback missing uuid or RecordUrl:', JSON.stringify(p));
  }

  res.sendStatus(200);
}

/* Accept GET and POST on every hook: Plivo applications can be set to either,
   and a browser GET is the quickest way to eyeball the XML by hand. */
const both = (path, handler) => {
  plivoRouter.get(path, handler);
  plivoRouter.post(path, handler);
};

both('/answer', answer);
both('/outbound', outbound);
both('/hangup', hangup);
both('/dial-done', dialDone);
both('/dial-events', dialEvents);
both('/recording', recording);
