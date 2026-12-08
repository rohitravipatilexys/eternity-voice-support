/**
 * Plivo XML helpers — a direct port of the PHP build's vs_e(),
 * vs_normalise_sip_target() and vs_record_xml().
 */
import { toE164 } from '../shared/phone-number.ts';
import { config, baseUrl } from './config.ts';

/** Escape for use inside an XML attribute or text node. */
export function xe(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sendXml(res, xml) {
  res.set('Content-Type', 'text/xml; charset=utf-8');
  res.send(xml);
}

export function speakResponse(message) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Response>\n' +
    `  <Speak language="en-GB" voice="WOMAN">${xe(message)}</Speak>\n` +
    '</Response>'
  );
}

/** Plivo may label the destination any of several ways. Take the first real one. */
export function destinationOf(params) {
  for (const key of ['To', 'Destination', 'DialedNumber', 'SIPURI']) {
    if (params[key]) return String(params[key]);
  }
  return '';
}

/**
 * Work out what a dial destination actually is.
 *
 * Accepts "eternitytest123", "eternitytest123@phone.plivo.com",
 * "sip:eternitytest123@phone.plivo.com", "+919876543210", "919876543210".
 *
 * Returns { type: 'sip' | 'number', value } or null. For SIP the value is the
 * bare username with the host stripped, because the caller re-adds
 * @phone.plivo.com.
 */
export function normaliseSipTarget(raw) {
  let value = String(raw ?? '').trim();
  if (value === '') return null;

  value = value.replace(/^sips?:/i, '');

  // Anything with an @ is a SIP URI.
  if (value.includes('@')) {
    const user = value.split('@', 1)[0].replace(/[^A-Za-z0-9_.-]/g, '');
    return user === '' ? null : { type: 'sip', value: user };
  }

  // Digits (with an optional +) are a phone number.
  if (/^\+?[0-9][0-9\s-]{4,}$/.test(value)) {
    return { type: 'number', value: toE164(value, config.countryCode) };
  }

  // Otherwise treat it as a bare endpoint username.
  const user = value.replace(/[^A-Za-z0-9_.-]/g, '');
  return user === '' ? null : { type: 'sip', value: user };
}

/**
 * XML that records the whole conversation, for use immediately before <Dial>.
 *
 * recordSession keeps recording in the background until the call ends, so it
 * captures both legs rather than just the caller. startOnDialAnswer holds off
 * until the agent actually picks up, so ringing time is not recorded.
 *
 * redirect="false" matters: without it Plivo jumps to the action URL when the
 * recording finishes and the rest of the XML never runs.
 *
 * The CallUUID rides on the callback URL because Plivo does not include it in
 * the recording callback body — without it there is no way to attach the
 * finished file to the right call.
 *
 * Returns '' when recording is switched off.
 */
export function recordXml(req, callUuid) {
  if (!config.recordCalls) return '';

  let callback = `${baseUrl(req)}/plivo/recording`;
  if (callUuid) callback += `?uuid=${encodeURIComponent(callUuid)}`;

  let xml =
    '  <Record recordSession="true" startOnDialAnswer="true" redirect="false"' +
    ` fileFormat="${xe(config.recordingFormat)}"` +
    ` recordChannelType="${xe(config.recordingChannel)}"` +
    ` callbackUrl="${xe(callback)}" callbackMethod="POST" />\n`;

  const announcement = String(config.recordingAnnouncement || '').trim();
  if (announcement !== '') {
    xml += `  <Speak language="en-GB" voice="WOMAN">${xe(announcement)}</Speak>\n`;
  }
  return xml;
}

/**
 * The <Dial> wrapper both answer and outbound build, minus its contents.
 *
 * `redirect` decides who owns the rest of the caller's call once the dial
 * ends. With it false Plivo posts to the action URL, throws the reply away
 * and carries on with whatever follows <Dial> in this document — so anything
 * after it plays on every outcome alike. With it true the action URL's reply
 * IS the rest of the call, which is the only way to say something to a
 * caller nobody answered without also saying it to one whose conversation
 * has just finished.
 *
 * Inbound passes true. Outbound stays false: there is nothing after its
 * <Dial> to guard against, and its caller is the agent, who should never
 * hear the announcement meant for customers.
 */
export function dialOpen(req, callerId, redirect = false) {
  const root = baseUrl(req);
  return (
    `  <Dial callerId="${xe(callerId)}"` +
    ` timeout="${Number(config.ringTimeout) || 30}"` +
    ` action="${xe(`${root}/plivo/dial-done`)}" method="POST"` +
    ` callbackUrl="${xe(`${root}/plivo/dial-events`)}" callbackMethod="POST"` +
    ` redirect="${redirect ? 'true' : 'false'}">\n`
  );
}
