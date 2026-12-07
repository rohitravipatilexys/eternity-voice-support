/**
 * Configuration for the Node build.
 *
 * Three sources, highest priority first:
 *   1. Real environment variables (what you would use on a server)
 *   2. .env in this folder
 *   3. ../voice-support/config.php  <- READ ONLY, never written
 *
 * Source 3 is why "same login as the PHP code" works with no setup: if you
 * have not created a .env yet, this reads the credentials the PHP build is
 * already using so both consoles accept the same dashboard password and
 * register as the same Plivo endpoint. The PHP folder is only ever opened for
 * reading — nothing in this project writes to it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PHP_CONFIG = path.resolve(ROOT, '..', 'voice-support', 'config.php');

/* ----------------------------------------------------------------- .env */

function readEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    // strip one matching pair of quotes
    if (value.length > 1 && /^(".*"|'.*')$/s.test(value)) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

/* ------------------------------------------------------------- php file */

/**
 * Pull scalars out of the PHP `return [ 'key' => 'value', ];` array.
 *
 * Deliberately narrow: it understands quoted strings, bare numbers and
 * true/false, which is everything config.php actually contains. Anything
 * cleverer in that file is ignored rather than guessed at.
 */
function readPhpConfig(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  let src;
  try {
    src = fs.readFileSync(file, 'utf8');
  } catch {
    return out;
  }
  // drop comments so a commented-out key never wins
  src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)(\/\/|#).*$/gm, '$1');

  const pair = /'([A-Za-z0-9_]+)'\s*=>\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|(true|false)|(-?\d+(?:\.\d+)?))/g;
  let m;
  while ((m = pair.exec(src)) !== null) {
    const key = m[1];
    if (m[2] !== undefined) out[key] = m[2].replace(/\\(['\\])/g, '$1');
    else if (m[3] !== undefined) out[key] = m[3].replace(/\\(["\\])/g, '$1');
    else if (m[4] !== undefined) out[key] = m[4] === 'true';
    else out[key] = Number(m[5]);
  }
  return out;
}

const fileEnv = readEnvFile(path.join(ROOT, '.env'));
const php = readPhpConfig(PHP_CONFIG);
export const phpConfigFound = Object.keys(php).length > 0;

/** env var -> .env -> php key -> default */
function pick(envKey, phpKey, fallback) {
  const fromEnv = process.env[envKey] ?? fileEnv[envKey];
  if (fromEnv !== undefined && String(fromEnv).trim() !== '') return String(fromEnv).trim();
  if (phpKey && php[phpKey] !== undefined && php[phpKey] !== '') return php[phpKey];
  return fallback;
}

function pickBool(envKey, phpKey, fallback) {
  const raw = pick(envKey, phpKey, fallback);
  if (typeof raw === 'boolean') return raw;
  return /^(1|true|yes|on)$/i.test(String(raw));
}

function pickInt(envKey, phpKey, fallback) {
  const n = parseInt(String(pick(envKey, phpKey, fallback)), 10);
  return Number.isFinite(n) ? n : fallback;
}

/* Everything this app stores lives in one folder, and DATA_DIR moves it.
   Useful on a server where the checkout is redeployed over the top, and the
   only way to run a second instance — a test one — without it writing into
   the accounts and call history of the first. */
const dataDir = pick('DATA_DIR', null, path.join(ROOT, 'data'));

export const config = {
  port: pickInt('PORT', null, 8090),

  // Plivo account
  authId: pick('PLIVO_AUTH_ID', 'auth_id', ''),
  authToken: pick('PLIVO_AUTH_TOKEN', 'auth_token', ''),
  number: pick('PLIVO_NUMBER', 'number', ''),
  countryCode: pick('COUNTRY_CODE', 'country_code', '+91'),

  // Browser endpoint the console registers as
  endpointUsername: pick('ENDPOINT_USERNAME', 'endpoint_username', ''),
  endpointPassword: pick('ENDPOINT_PASSWORD', 'endpoint_password', ''),

  // Public base URL of THIS app. Empty = derive from the incoming request,
  // which is what makes a fresh cloudflared hostname work with no edit.
  publicUrl: pick('PUBLIC_URL', null, '').replace(/\/+$/, ''),

  /*
   * THE TWO ACCOUNTS. This is the only place either of them is defined.
   *
   * The one who takes calls is "user" and the one who reads the records is
   * "admin". The first used to default to "admin" itself, from before there
   * was a second role — so the agent was called admin and the administrator
   * had to be called something else. Two names for the wrong two things.
   *
   * A username is not a second secret. It is here so the console knows who
   * signed in and can say so, and it is still checked, so a blank or wrong
   * one does not get past the gate.
   *
   * One agent account, because one Plivo endpoint registers in one browser at
   * a time; a real agent directory needs a second endpoint per agent first.
   */
  dashboardUser: pick('DASHBOARD_USER', 'dashboard_user', 'user'),
  dashboardPassword: pick('DASHBOARD_PASSWORD', 'dashboard_password', ''),

  /*
   * The admin reads the history, the phone book and the audit trails, and
   * cannot make or take a call.
   *
   * The name has a default; the password deliberately does not, and the
   * account does not exist until one is set — matchAccount() skips any
   * account with an empty password. So an admin appears when somebody asks
   * for one by choosing a password, never by itself.
   */
  adminUser: pick('ADMIN_USER', 'admin_user', 'admin'),
  adminPassword: pick('ADMIN_PASSWORD', 'admin_password', ''),
  ringTimeout: pickInt('RING_TIMEOUT', 'ring_timeout', 30),

  // Recording
  recordCalls: pickBool('RECORD_CALLS', 'record_calls', true),
  /* Spoken before the two legs are joined, so it costs every call the time it
     takes to say — on an inbound call the customer hears all of it before the
     agent's browser even rings. Short is not only tidier, it is faster to a
     conversation. Keep it true, though: an announcement that claims a purpose
     the recordings are not used for is worse than no purpose at all. */
  recordingAnnouncement: pick(
    'RECORDING_ANNOUNCEMENT',
    'recording_announcement',
    'This call is being recorded.',
  ),
  recordingFormat: pick('RECORDING_FORMAT', 'recording_format', 'mp3'),
  recordingChannel: pick('RECORDING_CHANNEL', 'recording_channel', 'stereo'),

  // Node-only. Random per boot if unset, which logs everyone out on restart.
  sessionSecret: pick('SESSION_SECRET', null, ''),

  // Where this app keeps its own call history. Separate from the PHP store on
  // purpose: two processes writing one JSON file is a corruption waiting to
  // happen, and each console should own its own data.
  dataFile: path.join(dataDir, 'calls.json'),

  /* Bundled 8-second tone for seeded demo rows when this machine has no
     Plivo credentials. The path comes from this file's own location, so a
     different working directory or DATA_DIR still finds it, and an upgrade
     plays rows that were seeded earlier. A configured account never reads it. */
  sampleRecordingFile: path.join(ROOT, 'assets', 'sample-recording.mp3'),

  // The phone book. Its own file, so a rolled-over call history never takes
  // contacts with it.
  contactsFile: path.join(dataDir, 'contacts.json'),

  // The two audit trails the admin screens read. Separate files from the data
  // they describe: a trail that could be lost with the thing it records is
  // not a trail.
  /* The accounts. Seeded from the two above the first time the server runs
     with an empty store, and the authority for every sign-in after that —
     delete this file and restart to go back to what .env says. */
  usersFile: path.join(dataDir, 'users.json'),

  /* Signed-in sessions. Its own file because it is the only store whose
     records are worthless the moment they expire — losing it signs everyone
     out, which is inconvenient, while losing call history is not
     recoverable at all. Keeping them apart means neither can take the other
     down with it. */
  sessionsFile: path.join(dataDir, 'sessions.json'),

  loginLogFile: path.join(dataDir, 'logins.json'),
  contactLogFile: path.join(dataDir, 'contact-log.json'),

  phpConfigPath: PHP_CONFIG,
  phpConfigFound,
};

/** Where credentials actually came from — surfaced by /api/health. */
export function configSources() {
  const source = (envKey, phpKey) => {
    if (process.env[envKey] !== undefined && String(process.env[envKey]).trim() !== '') return 'environment';
    if (fileEnv[envKey] !== undefined && String(fileEnv[envKey]).trim() !== '') return '.env';
    if (phpKey && php[phpKey] !== undefined && php[phpKey] !== '') return 'voice-support/config.php';
    return 'default';
  };
  return {
    adminUser: source('ADMIN_USER', 'admin_user'),
    dashboardUser: source('DASHBOARD_USER', 'dashboard_user'),
    dashboardPassword: source('DASHBOARD_PASSWORD', 'dashboard_password'),
    endpointUsername: source('ENDPOINT_USERNAME', 'endpoint_username'),
    plivoNumber: source('PLIVO_NUMBER', 'number'),
    authId: source('PLIVO_AUTH_ID', 'auth_id'),
  };
}

/**
 * Base URL of this app. Configured value wins; otherwise work it out from the
 * request, honouring the proxy headers a tunnel sets.
 */
export function baseUrl(req) {
  if (config.publicUrl) return config.publicUrl;
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}
