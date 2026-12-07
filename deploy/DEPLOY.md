# Deploying the Node console to eternity-voice.deploystage.com

Target: `/var/www/html/eternity-voice.deploystage.com/voice-console-node`
on the DigitalOcean droplet `Lexys-Websites-Hoster` (64.227.170.27).

Apache does not serve this app. It reverse-proxies every path to the Node
process on `127.0.0.1:8090`, which serves the built React client, the JSON API
and the Plivo webhooks itself.

Two files ship with these instructions:

| File | Goes to |
|---|---|
| `eternity-voice.deploystage.com.conf` | `/etc/apache2/sites-available/` |
| `eternity-voice.service` | `/etc/systemd/system/` |

---

## Which files to copy

Copy the whole `voice-console-node` folder **except four things**, which are
either rebuilt on the server or belong only to the machine they are on:

| Leave behind | Why |
|---|---|
| `node_modules/`, `client/node_modules/` | 63MB of platform-specific binaries. `npm ci` rebuilds them in step 2. |
| `data/` | The accounts, call history, phone book and audit trails of the machine it came from. Copying it would move one box's password hashes and call records onto another. The server creates its own on first run. |
| `.env` | Holds `SESSION_SECRET` and the passwords. Write a fresh one on the server (step 3) with its own secret. |
| `*.log` | Local noise. |

Everything else ships, and all of it is needed:

```
server/      the API, the Plivo webhooks, the stores
shared/      Call classification and CSV helpers imported by the server
assets/      the demo recording played when Plivo credentials are absent
client/      the React source, plus client/dist once it is built
scripts/     seed-demo.ts
deploy/      this file, the vhost and the unit file
package.json  package-lock.json  tsconfig.json  .env.example  README.md
```

`assets/sample-recording.mp3` has to be in that copy. The server resolves it
from the location of `server/config.ts`, not from the process working directory
and not from `data/`. Seeded rows then play after an upgrade without running
seed again. Leaving the file behind makes those rows fail with "the demo
sample could not be loaded."

`shared/` is the one that gets forgotten: it sits outside `server/` and looks
like client code, but `server/call-list.ts` imports from it, so a deploy that
syncs only `server/` and `client/` crashes on startup.

`client/dist/` is gitignored because it is a build artefact, not because it is
optional — the server returns a 503 on every page without it. Either copy it
or build it on the box (step 2).

## 0. DNS — nothing works until this is done

As of 25 Nov 2026 `eternity-voice.deploystage.com` does not resolve at all.
`deploystage.com` is hosted away from this droplet (AWS), so the record has to
be added wherever that zone lives:

```
eternity-voice   A   64.227.170.27
```

Confirm before going further — Let's Encrypt validates over the public name, so
a missing record fails the certificate too:

```bash
dig +short eternity-voice.deploystage.com
```

## 1. Node

```bash
node -v    # needs >= 18
```

If it is missing, install it from NodeSource rather than apt — this droplet
still runs EOL Ubuntu 24.10 and its archived repos carry an old Node.

## 2. Build the client

The server only serves the React app if `client/dist/index.html` exists;
otherwise every page returns a 503 "client has not been built" notice.

```bash
cd /var/www/html/eternity-voice.deploystage.com/voice-console-node
npm ci && npm --prefix client ci && npm run build
ls client/dist/index.html
```

## 3. Fill in `.env` — it cannot fall back here

On your laptop the app reads missing credentials from `../voice-support/config.php`.
That sibling folder does **not** exist on this server (the PHP build lives under
`/var/www/preview/`), so every value has to be set in `.env` on the box:

```
PORT=8090
PLIVO_AUTH_ID=…
PLIVO_AUTH_TOKEN=…
PLIVO_NUMBER=+918031792130
ENDPOINT_USERNAME=…
ENDPOINT_PASSWORD=…
DASHBOARD_PASSWORD=…        # not the demo one
ADMIN_PASSWORD=…            # omit it and there is NO admin account on this box
PUBLIC_URL=https://eternity-voice.deploystage.com
SESSION_SECRET=…            # node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`DASHBOARD_PASSWORD` and `ADMIN_PASSWORD` only seed `data/users.json`, and only
for a username that is not already in it. After the first boot the store is the
authority and both are changed in the app, not here.

Lock it down and make the call store writable by the service user:

```bash
chmod 600 .env && chown ubuntu:ubuntu .env
mkdir -p data && chown -R ubuntu:ubuntu data
```

`data/` also holds `downloads/`, where the Downloads page writes a ZIP of
recordings and deletes it an hour later. Nothing else needs doing — the folder
is created on demand and swept on every boot — but the partition needs room for
one month of recordings at a time (roughly 4KB per second of audio), and the
page refuses to build an archive when it does not have it.

## 4. Run it as a service

```bash
cp deploy/eternity-voice.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now eternity-voice
systemctl status eternity-voice --no-pager
curl -s localhost:8090/api/health
```

Logs: `journalctl -u eternity-voice -f` — the Plivo webhook lines appear here.

## 5. Apache

```bash
a2enmod proxy proxy_http headers rewrite ssl
mkdir -p /var/www/html/eternity-voice.deploystage.com/public
cp deploy/eternity-voice.deploystage.com.conf /etc/apache2/sites-available/
a2ensite eternity-voice.deploystage.com
apache2ctl configtest && systemctl reload apache2
```

Check the app answers over the public name, and that the folder does not:

```bash
curl -s http://eternity-voice.deploystage.com/api/health
curl -s -o /dev/null -w '%{http_code}\n' http://eternity-voice.deploystage.com/.env   # expect 404
```

## 6. TLS — mandatory, not optional

Browsers only grant microphone access on HTTPS. On plain HTTP the console
loads and then fails the moment an agent tries to answer a call.

```bash
certbot certonly --webroot \
  -w /var/www/html/eternity-voice.deploystage.com/public \
  -d eternity-voice.deploystage.com
```

Then in the conf: uncomment the whole `*:443` block, and in the `*:80` block
swap the three `ProxyPass`/`ProxyPassReverse`/`RequestHeader` lines for the
commented `RewriteRule` redirect above them.

```bash
apache2ctl configtest && systemctl reload apache2
curl -sI https://eternity-voice.deploystage.com/ | grep -iE 'permissions-policy|content-security-policy'
```

Both headers must come back — `microphone=(self)` and a CSP naming
`cdn.plivo.com`. This droplet sends site-wide headers that disable the
microphone and block the Plivo SDK; the vhost overrides them for this host only.

## 7. Point Plivo at it

```bash
curl -s https://eternity-voice.deploystage.com/api/health
```

The URLs to paste into Console → Voice → Applications:

- Answer URL (inbound) → `https://eternity-voice.deploystage.com/plivo/answer`
- Answer URL (outbound) → `https://eternity-voice.deploystage.com/plivo/outbound`
- Hangup URL (both) → `https://eternity-voice.deploystage.com/plivo/hangup`

---

## Still open after this

- **The webhooks are unauthenticated.** Anyone who finds the URLs can POST fake
  calls. Validate `X-Plivo-Signature-V3` before trusting a request.
- **The droplet runs EOL Ubuntu 24.10** — no security patches since July 2025.
  A rebuild on 24.04 or 26.04 LTS is the real fix.
- **Calls are recorded** (`RECORD_CALLS=true`). Keep the announcement in place.
