/**
 * Eternity support console — Node server.
 *
 * JSON API, Plivo webhooks, and in production the built React client.
 * With no config of its own, this process reads ../voice-support/config.php
 * and nothing else from that tree.
 */
import express from 'express';
import session from 'express-session';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.ts';
import { JsonSessionStore } from './session-store.ts';
import { apiRouter } from './routes/api.ts';
import { ensureSeeded } from './users.ts';
import { startSweeping } from './downloads.ts';
import { plivoRouter } from './routes/plivo.ts';
import { verifyPlivoWebhook } from './plivo-signature.ts';

const app = express();

// Behind cloudflared/ngrok the real scheme and host arrive in headers. Without
// this the app would build http:// callback URLs for an https tunnel and mark
// the session cookie insecure.
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(express.json());
app.use(express.urlencoded({ extended: true })); // Plivo posts form-encoded

app.use(
  session({
    name: 'vsnode.sid', // distinct from PHPSESSID so both consoles can be open at once
    /* Without a store this is express-session's MemoryStore, which a
       restart empties — every agent signed out mid-shift, and inbound calls
       ringing nowhere until they notice. SESSION_SECRET alone never fixed
       that: the secret only decides whether the cookie still verifies. */
    store: new JsonSessionStore(),
    secret: config.sessionSecret || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto', // https when the proxy says so, plain http on localhost
      maxAge: 12 * 60 * 60 * 1000,
    },
  }),
);

app.use('/api', apiRouter);
/**
 * One stdout line per Plivo webhook.
 *
 * A missed call and a call that never arrived both leave answeredAt null, so
 * the log is what tells them apart. The full payload is too wide to scan.
 */
const WEBHOOK_FIELDS = [
  "CallUUID",
  "From",
  "To",
  "Event",
  "CallStatus",
  "DialStatus",
  "DialAction",
  "DialHangupCause",
  "HangupCause",
  "RecordUrl",
];

app.use("/plivo", verifyPlivoWebhook, (req, _res, next) => {
  const p = { ...req.query, ...req.body };
  const shown = WEBHOOK_FIELDS.filter((k) => p[k] !== undefined && p[k] !== "")
    .map((k) => `${k}=${p[k]}`)
    .join(" ");
  console.log(`[plivo] ${req.method} ${req.originalUrl.split("?")[0]} ${shown}`);
  next();
});

app.use('/plivo', plivoRouter);

/* --------------------------------------------------------- the client */

const dist = path.join(ROOT, 'client', 'dist');
const built = fs.existsSync(path.join(dist, 'index.html'));

if (built) {
  app.use(express.static(dist, { index: false }));
  // SPA fallback — every non-API path renders the app and lets the router sort it out
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  app.get('*', (_req, res) => {
    res
      .status(503)
      .type('html')
      .send(
        '<!doctype html><meta charset="utf-8"><title>Client not built</title>' +
          '<style>body{font:16px/1.6 system-ui;margin:3rem auto;max-width:40rem;padding:0 1rem}' +
          'code{background:#f1f1f4;padding:.15em .4em;border-radius:4px}</style>' +
          '<h1>The React client has not been built yet</h1>' +
          '<p>For development, run the Vite dev server and open it instead ' +
          '(it proxies the API back here):</p>' +
          '<pre><code>npm run dev</code></pre>' +
          '<p>For a single-port production build:</p>' +
          '<pre><code>npm run build\nnpm start</code></pre>' +
          `<p>The API itself is already up — try <a href="/api/health">/api/health</a>.</p>`,
      );
  });
}

/* ------------------------------------------------------------- errors */

app.use((err, _req, res, _next) => {
  console.error('[error]', err);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Server error.' });
});

/* Create the accounts from config if the store is empty. Awaited before
   listening, so the first sign-in cannot race the seed. */
const seed = await ensureSeeded();

/* Clears any ZIP left behind by the last run — the links that reached them
   did not survive the restart, so the files are unreachable litter — and
   keeps clearing expired ones every five minutes. */
startSweeping();

const server = app.listen(config.port, () => {
  const where = `http://localhost:${config.port}`;
  console.log('');
  console.log(`  Eternity support console (Node)  ${where}`);
  console.log(`  Client build                     ${built ? 'serving client/dist' : 'NOT BUILT — use npm run dev'}`);
  console.log(`  Call store                       ${config.dataFile}`);
  console.log(`  Phone book                       ${config.contactsFile}`);
  if (!config.sessionSecret) {
    console.log('  SESSION_SECRET                   not set — agents are signed out on restart');
  }
  if (config.phpConfigFound) {
    console.log('  Credentials                      falling back to ../voice-support/config.php (read-only)');
  }
  console.log(`  Accounts                         ${config.usersFile}`);
  if (seed.seeded.length) {
    console.log(`  Seeded from configuration        ${seed.seeded.join(', ')}`);
  }
  if (!config.dashboardPassword) {
    console.log('  WARNING                          no dashboard password configured — sign-in will fail');
  }
  if (!config.authToken) {
    console.log('  WARNING                          PLIVO_AUTH_TOKEN not set — call webhooks will be rejected');
  }
  console.log('');
  console.log(`  Plivo Answer URL (inbound)       ${config.publicUrl || '<tunnel>'}/plivo/answer`);
  console.log(`  Plivo Answer URL (outbound)      ${config.publicUrl || '<tunnel>'}/plivo/outbound`);
  console.log(`  Plivo Hangup URL (both)          ${config.publicUrl || '<tunnel>'}/plivo/hangup`);
  console.log('');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
