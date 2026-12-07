# Eternity Support Console

**The support desk's telephone, run from a browser tab.**

Customers ring one published number — **+91 80 3179 2130**. The call arrives in
the agent's browser. There is no handset on the desk, no softphone to install
and no extension to dial: the agent answers in the tab and talks through the
computer's headset. Outbound calls work the same way — pick a name or type a
number, press call, and the customer's phone rings showing the company number,
not the agent's.

Every call on that line is announced, recorded, timed and stored, and an
administrator can read the whole of it afterwards or export a month of it at a
time.

---

## Who uses it

Two kinds of sign-in, with deliberately different powers.

| | **Agent** | **Administrator** |
| --- | --- | --- |
| Takes and makes calls | Yes | **No** — holds no phone credentials at all |
| Sees calls | Their own | Every call on the console |
| Phone book | Read and edit | Read and edit |
| Export recordings | No | Yes |
| Manage accounts | No | Yes |
| Read sign-in records | No | Yes |

The administrator cannot be given a call even by accident — the role is never
issued the telephone credentials in the first place, so the separation is a
fact about the system rather than a hidden menu item.

---

## A call, start to finish

1. A customer dials the support number.
2. The telephone provider asks this application what to do with the call.
3. The caller hears the recording announcement: *"This call is being recorded."*
4. The agent's browser rings — the tab title flashes `☎ Incoming` and a desktop
   notification appears, so a tab sitting in the background is still noticed.
5. The agent answers. Recording runs for the whole conversation, both sides.
6. Either party hangs up. Within a moment the call appears in the history with
   its outcome and duration, and the recording becomes playable beside it a
   minute or two later, once the provider has finished writing the file.

A call nobody answers is kept too, marked as missed with the reason the network
gave — so an unanswered call is a record, not a silence.

---

## What the agent sees

**Calls** — the live console. Four counters across the top — **Ringing now**,
**In progress**, **Handled** and **Missed** — each of which is a link through to
that slice of the history. Beside them the support line's own state
(*Listening* when the browser is registered and able to receive calls), and
recent activity below, switchable between Recent, Recorded and All without
leaving the page. A button in the corner places a new call.

**Call history** — every call the agent has taken or made, filterable by outcome,
searchable by number or name, 25 to a page, with the recording playable in the
row and downloadable beside it.

**Phone book** — names against numbers. A number in the book shows as the name
everywhere else in the console, so the agent sees who is calling rather than ten
digits. Every change to it is logged.

## What the administrator sees

**All calls** — the same history, across every agent.

**Downloads** — pick a date range of up to one month and take the lot away:
a ZIP holding one audio file per recorded call plus `calls.csv`, a row per call
with time, direction, contact, number, outcome, duration, the matching file
name, and a **SHA-256 checksum** of each recording so a recipient can prove the
audio they were given is the audio that was sent. The page shows how many calls
and roughly how large the archive will be *before* anything is built. The
finished link lives for one hour, works only for the account that created it,
and the file is deleted afterwards.

**Users** — add and remove accounts, reset passwords. Five wrong passwords lock
an account for fifteen minutes.

**Login logs** — every sign-in attempt, successful or not, with the time and the
address it came from.

---

## Recording, and the legal position

Recording is on, in both directions, for every call, and every caller is told so
before the conversation starts. The announcement is one sentence and is spoken
before the two sides are joined.

**Do not switch the announcement off without legal advice.** Recording a person
without telling them is unlawful in many jurisdictions, and for a SEBI-regulated
business the disclosure requirement is stricter rather than looser. The wording
itself is configurable, and it should stay honest: naming a purpose is a claim
about what the recordings are used for, so it belongs there only if it is true.

Retention, who may listen, and where the audio physically sits are still open
questions for compliance to answer. The recordings are currently held by the
telephone provider and fetched on demand; this application stores no audio of
its own except inside an export, for the hour that export lives.

---

## What it does not do yet

These are limits worth knowing before anyone plans around the system.

- **One agent at a time.** The telephone provider allows a single browser
  registration per endpoint. Another signed-in tab can choose **Take over**.
  The active tab releases the line after its call ends, and the new tab
  registers with Plivo.
- **The tab has to stay open.** Closing it is the same as going off-shift; the
  line stops ringing anywhere.
- **A secure address is required.** Browsers grant microphone access only over
  HTTPS, so the console cannot run on a plain `http://` host.
- **One call, two people.** There is no transfer to a colleague, no conference
  and no voicemail — an unanswered call is recorded as missed.
- **No menu for the caller.** Calls ring straight through; there is no "press 1
  for support" layer in front of them.

## Before it carries real customers

- **Rotate the telephone provider's auth token.** It has been shared in plain
  text and should be considered compromised.
- **Replace the demonstration passwords** on the public server. Three accounts
  currently share one obvious password.
- **Verify signed callbacks in staging.** Set `PLIVO_AUTH_TOKEN` and make sure
  `PUBLIC_URL`, when set, matches the public webhook origin. Exercise incoming,
  outgoing, missed and recorded calls through the proxy.
- **Stop sending the telephone password to the browser.** It is handed to the
  page so the browser can register for calls; a short-lived token should be
  issued instead.
- **The server's operating system is past end of life** and has had no security
  updates since July 2025. It needs rebuilding on a supported release.

## Where it runs

| | |
| --- | --- |
| Current address | `https://eternity-voice.deploystage.com` |
| Telephony | Plivo (numbers, call routing, recording storage) |
| Application | A Node server that also serves the React interface — one process, one port |

Two complete builds of this console exist side by side: the original **PHP**
build in `../voice-support` and this **Node + React** one. Both can be signed
into at once, but only one can receive calls — whichever the provider's call
routing currently points at, which today is this one. The PHP build is never
written to by anything here.

---
---

## Technical reference

Everything below is for whoever maintains the code.

### The Node + React build

A second implementation of the Plivo support console, built on Node (Express)
and React (Vite). It does everything the PHP build in `../voice-support` does:
inbound calls ring in the browser, outbound calls can be placed from the
console, both directions are recorded, and the history is filterable with
playback.

**The PHP build is untouched and still works.** Nothing in this folder writes
to `../voice-support`. The only contact between them is one read: if this app
has no configuration of its own, it reads that folder's `config.php` so both
consoles accept the same dashboard password and register as the same Plivo
endpoint. That is what "same login" means here.

---

### Quick start

```powershell
npm run install:all
npm run build
npm start
```

Use Node 18.19 or newer. The frontend is built by Vite, and the backend
runs TypeScript through `tsx`. Run `npm run typecheck` to check the frontend,
backend, shared code, and tests. Strict mode is disabled while remaining
implicit types are migrated. Run the TypeScript test suite with `npm test`.
To run a single file, use `node --import tsx --test test/store.test.ts`.

Then open <http://localhost:8090>. The sign-in password is the one already in
`../voice-support/config.php`.

For day-to-day development, run both dev servers instead — Vite on 5173 with
hot reload, proxying the API to 8090:

```powershell
npm run dev
```

Open <http://localhost:5173> for that mode.

To bring the whole thing up with a public tunnel after a reboot or sleep:

```powershell
.\start-local.ps1
```

---

### How it relates to the PHP build

|                      | PHP (`../voice-support`) | Node (this folder)      |
| -------------------- | ------------------------ | ----------------------- |
| Port                 | 8080                     | 8090                    |
| Session cookie       | `PHPSESSID`              | `vsnode.sid`            |
| Call store           | `voice-support/data/`    | `voice-console-node/data/` |
| Dashboard password   | `config.php`             | same file, or `.env`    |
| Plivo endpoint       | `config.php`             | same file, or `.env`    |

Different ports and different cookie names mean **both consoles can be signed
in at the same time in the same browser**. The stores are separate on purpose:
two processes writing one JSON file is a corruption waiting to happen, and each
console owning its own history keeps the comparison honest.

#### The one thing that cannot run twice

A Plivo Application points at exactly **one** Answer URL. So whichever app the
Applications currently name is the one that receives calls — pointing them at
the Node URLs stops the PHP console ringing, and vice versa. Everything else
(signing in, browsing history, playing old recordings) works in both at once.

Switching is just editing the two Applications at
[cx.plivo.com → Applications](https://console.plivo.com/voice/applications/):

| Application         | PHP URL                      | Node URL                 |
| ------------------- | ---------------------------- | ------------------------ |
| `eternity-inbound`  | `<tunnel>/plivo/answer.php`  | `<tunnel>/plivo/answer`  |
| `eternity-outbound` | `<tunnel>/plivo/outbound.php`| `<tunnel>/plivo/outbound`|
| both — Hangup       | `<tunnel>/plivo/hangup.php`  | `<tunnel>/plivo/hangup`  |

`start-local.ps1` prints the Node ones with the current tunnel hostname filled
in, so they can be pasted straight across.

---

### Configuration

Three sources, highest priority first:

1. real environment variables
2. `.env` in this folder (copy `.env.example`)
3. `../voice-support/config.php` — **read only**

So it runs with no setup at all, and a `.env` key overrides the PHP value for
the Node build only. `GET /api/health` reports which source each credential
actually came from:

```powershell
curl http://localhost:8090/api/health
```

Two settings have no PHP equivalent:

- `PORT` — defaults to 8090 so it never collides with the PHP server.
- `SESSION_SECRET` — signs the session cookie. Without it a random secret is
  generated per boot, so a cookie issued before a restart is rejected after
  one. Fine locally, not fine on a server. Setting it does **not** keep
  agents signed in across a restart on its own: sessions are held in
  express-session's default in-memory store, which the restart empties
  either way. See the session-store item under "Still open, in code terms".
  Generate one with:

  ```powershell
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```

`PUBLIC_URL` should normally stay **empty**. Empty means every callback URL is
derived from the incoming request, which is what lets a fresh cloudflared
hostname work with no edit. Set it only when the app has a permanent address.

---

### URL map

Same contract as the PHP build, minus the `.php`:

| PHP                        | Node                   | Purpose                        |
| -------------------------- | ---------------------- | ------------------------------ |
| `dashboard.php`            | `/`                    | the console                    |
| `calls.php?filter=…`       | `/calls?filter=…`      | filtered history               |
| `api/session.php`          | `/api/session`         | GET = am I signed in, POST = sign in |
| `api/logout.php`           | `/api/logout`          | sign out                       |
| `api/calls.php`            | `/api/calls`           | call list (polled)             |
| `api/call-status.php`      | `/api/call-status`     | what happened in the browser   |
| `api/recording.php?uuid=`  | `/api/recording?uuid=` | recording proxy                |
| `api/health.php`           | `/api/health`          | config sanity check            |
| `plivo/answer.php`         | `/plivo/answer`        | inbound Answer URL             |
| `plivo/outbound.php`       | `/plivo/outbound`      | outbound Answer URL            |
| `plivo/hangup.php`         | `/plivo/hangup`        | Hangup URL                     |
| `plivo/dial-done.php`      | `/plivo/dial-done`     | dial finished                  |
| `plivo/dial-events.php`    | `/plivo/dial-events`   | per-leg events                 |
| `plivo/recording.php`      | `/plivo/recording`     | recording ready                |

---

### How it works

Two independent feeds make up the console, exactly as in the PHP build:

1. **Polling `/api/calls`** — the history table, i.e. what the *server* saw via
   webhooks. Polling rather than server-sent events: an open SSE stream pins a
   worker for its whole lifetime, and it is one less thing to keep alive
   through a tunnel.
2. **The Plivo Browser SDK** — ringing and answering the actual audio, wrapped
   in `client/src/lib/usePlivo.ts`.

The SDK is an event emitter that wants to be set up once and torn down once, so
the client lives in a ref and the handlers are registered a single time. They
talk to React through `setState` and refs rather than closing over state, which
would otherwise go stale the moment a second call arrives.

`client/src/main.tsx` deliberately does **not** use `<StrictMode>`. StrictMode
mounts effects twice in development; this app registers a SIP endpoint on
mount, and doing that twice produces two registrations for one agent — Plivo
then rings whichever it feels like.

#### Things carried over from the PHP build

Both of these were real bugs, found the hard way, and the Node port keeps the
fixes:

- A destination is normalised **before** the `test` / `echo` keywords are
  checked, so a keyword is recognised whether it arrives as `test` or as
  `sip:test@phone.plivo.com` — the Browser SDK sends the latter.
- A bare national number (`9876543210`) is promoted to E.164 using
  `COUNTRY_CODE`. Without that Plivo fails instantly with no useful error.

---

### Responsive layout

The stylesheet came across from the PHP build, which handled
`prefers-reduced-motion` and had a single 640px block for side padding. It had
no plan for the call table, which is seven columns wide and scrolled sideways
inside its card — on a phone that put Duration, Cause and Recording off-screen,
so a recording could not be reached at all.

Every breakpoint in `client/src/styles.css` was chosen from a measurement:

| Width | What changes | Why |
| --- | --- | --- |
| ≤ 1180px | tighter table cell padding | the console table was exactly at its limit at 1024px |
| ≤ 1023.98px | **history table becomes one card per call** | it carries an audio player and needs ~950px |
| ≤ 767.98px | **console table becomes one card per call** | it has a compact Play link and needs only ~765px |
| ≤ 759.98px | header compacts, stats drop to 2 columns | the header stopped fitting on one line |
| ≤ 559.98px | dialog becomes a bottom sheet, smaller chips | one-handed reach |
| ≤ 379.98px | smaller stat values and labels | the narrowest phones still in use |
| height ≤ 560px | login card aligns to the top | centring clipped it on landscape phones |
| `pointer: coarse` | 44px minimum tap targets | sign-out measured 29px, switcher segments 26px |

#### The console's view switcher

**Recent / Recorded / All** sits in the Recent activity panel header and
filters the table **in place** — it never leaves the page. The segments are
`<button>`s in a `role="tablist"`, with the table wrapped in a `role="tabpanel"`
that `aria-labelledby` points at the selected segment. Arrow keys move between
segments; only the selected one is in the tab order, so Tab skips the control
as a whole rather than stopping three times.

`Recent` is capped at 10 rows (`RECENT_LIMIT` in `pages/Console.tsx`). Without
a cap it would show exactly what `All` shows, since the console already renders
every call the API returns.

Two things to leave alone:

- **The segments are not transitioned.** Fading the fill was observed to stall
  mid-flight, leaving the navy on the previously selected segment while the new
  one stayed white — the control then lies about which view is showing. Verified
  by removing the transition, after which the computed fills matched the
  selected classes in every state.
- The panel header wraps the pill onto its own row below about 414px, and the
  `pointer: coarse` block grows the segments to 40px for touch.

The filtered history page is still reachable — the four stat cards link to it.

#### Recordings in the table

`CallsTable` takes `recordings` (`'link'` or `'player'`) and `timeFormat`
(`'time'` or `'datetime'`) as separate props. They used to be one `mode` prop,
which meant the console could not gain inline players without also switching
its Started column to a date — the column would have changed format just from
flipping the view switcher.

The console passes `recordings="player"` for the Recorded view and `"link"`
elsewhere, with `timeFormat="time"` throughout. The history page passes
`"player"` and `"datetime"`.

Because the stacking threshold is keyed on `recordings` — a table with a player
needs ~950px, one with a link ~765px — **between 768px and 1023px the console's
Recorded view shows stacked cards while Recent and All stay a table**. That is
deliberate: the player genuinely needs the room, and the card form gives it a
full-width one (measured 636px at 900px wide, against 220px in the table at
1920px). Above 1024px every view is a table; below 768px every view is cards.

Polling pauses while a recording plays, on both pages, or the two-second
refresh would rebuild the table and reset the player. The console also clears
that flag when the view or the search changes: those unmount the `<audio>`, and
an unmounted element fires no pause or ended event, so the flag would otherwise
stay set and polling would never resume.

#### Dummy data for testing

```powershell
npm run seed            # 60 demo calls
npm run seed -- 150     # 150 of them
npm run seed:clear      # remove ONLY the demo calls
```

`scripts/seed-demo.ts` writes believable records straight to the store: a
weighted mix of statuses, matching hangup causes, ring and talk times that
agree with the status (a completed call has an answer time and a duration, a
missed one has neither), and a recording on about half the answered calls.
Timestamps spread back over three days, so the history page's date column shows
more than one date — a batch that all landed in one hour would never exercise
it.

Every record's uuid starts `demo-`, which is what makes `npm run seed:clear`
safe to run against a store that also holds real calls — verified with one real
call present: the 60 demo rows went, the real one stayed. `--clear-all` empties
the store completely.

The recording URLs point at a `media.plivo.com` path so they pass the recording
proxy's host check; pressing play on one fails, which is expected for a fake.

Two caveats: the script is a separate process from the server, so avoid running
it while a real call is in progress — the two could overwrite each other's
write. And the server reads the store fresh on every request, so new demo rows
appear on the next poll without a restart.

#### The recording column

Download is an icon rather than the word, so the column carries one control
shape beside the player instead of a control and a label. Losing the text means
the link needs an explicit `aria-label` — a `title` alone is not reliably
announced — and the accessibility tree confirms each one reads as
`link "Download this recording"`. It is a 30px square, 40px under
`pointer: coarse`.

**A long-standing bug this surfaced.** A call placed from the browser reports
its SIP URI rather than a number, and `fmtNumber` prefixed it with "+" and
printed all 58 characters of
`sip:eternitysupport…@phone.plivo.com` into a `nowrap` cell. That pushed the
table 83px past its card and hid the recording column's control entirely. Those
now render as **Browser endpoint**. Earlier responsive sweeps never caught it
because the seeded rows are all numeric — only real endpoint calls trigger it.

#### Pagination

25 rows a page, on both tables, via `lib/usePagination.ts` and
`components/Pagination.tsx`. The control renders nothing when everything fits
on one page, so `Recent` (capped at 10) never shows it.

It sits **below** the panel, not inside it, which is where antd places a
table's pager, and is right-aligned to match antd's `Table` default.

The look follows Ant Design: a total count, then prev, 32px numbered boxes
with a hairline border and 6px radius, then next. The current page takes the
primary colour on border and text while keeping its white fill — with the
brand plum standing in for antd's blue. The jump-by-five ellipsis carries no
border until hovered, as antd's does.

Below 560px the numbered boxes give way to antd's `simple` variant — just
`‹ 3 / 8 ›` — because eight boxes plus arrows need about 310px and a phone
does not have it.

Two things the hook has to get right:

- **`resetKey` sends you back to page 1** when the view, filter or search
  changes. Without it you could be on page 3 of a result set that a new search
  just cut to one page.
- **The page is clamped during render, not only in an effect.** Polling trims
  the list, and an effect-only clamp would leave one frame showing an empty
  page before it corrected itself. Verified by cutting the store from 60 calls
  to 30 while sitting on page 3: it moved to page 2 of 2 with five rows and
  never showed an empty table.

Changing page unmounts any playing `<audio>`, so both pages clear the
"playing" flag on a page change for the same reason they clear it on a view or
search change — see below.

Two things moving the pager out of the card knocked over, both now fixed:

- The card's stretch rule was `.content > .panel:last-child`. The pager renders
  after the panel but returns `null` on a single page, so the card's stretch
  would have switched itself off the moment pagination appeared. It is keyed on
  `.content > .panel` now.
- The floating call button is bottom-right and the pager's Next button is
  right-aligned directly under it. The clearance moved from inside the panel to
  `.content.has-fab`, and is 100px rather than 88px — the button occupies the
  bottom 80px, and 88px left only 4px of gap.

#### The header, and where the standby card went

The header and the standby card used to state the same two facts a few
centimetres apart: which line this is, and whether it is up. The card was
folded into the header and the duplication went with it — about 130px of
chrome, so the counters now start at y=98 instead of y=232.

The header's right-hand side is one "line" group: the radar, the state, and
the number set in tabular mono and grouped (`+91 80 3179 2130`). The radar came
across rather than being downgraded to a plain dot — it is the one piece of
character the console has, it just runs at 34px here, and 28px below 760px.

The tone is still driven by the real Plivo registration:

| State | Colour | Label | Rings |
| --- | --- | --- | --- |
| registered | green | Listening | expanding |
| connecting | amber | Connecting | expanding |
| login failed | red | Not registered | **stopped** |

The history page passes no `registration`, so there the group degrades to
"Support line" and the number with no radar.

Things worth keeping:

- `transform-box: fill-box` on the rings. Without it they scale about the
  SVG's origin and fly off to the top-left instead of growing from their own
  centre.
- `.radar { width: 100%; height: 100% }` where it is sized by a wrapper. The
  `<svg>` carries its own `width`/`height` attributes, which sizing the wrapper
  does **not** override — measuring the wrapper hides this, so check the SVG's
  own box.
- **`.topbar-right` wraps.** The line group is wider than the status pill it
  replaced; without wrapping it measured 326px on a 320px viewport and put the
  whole page into a horizontal scroll.

The hint "calls ring in this browser, keep the tab open" is now the group's
`title` rather than visible text. It was onboarding copy that earned a
permanent line of chrome.

The number is grouped by `fmtNumberSpaced`. Indian landlines and mobiles are
both ten digits and both can begin with 8, so it checks the metro STD codes
first — a Plivo DID is far more likely to be a metro landline. Getting that
wrong is how the support number first rendered as `+91 80317 92130` instead of
`+91 80 3179 2130`.

#### Incoming-call alerts

A support desk keeps this tab in the background most of the day, so a ringing
call raises two things from `lib/useCallAlert.ts`:

- **The tab title flashes** `☎ Incoming — +91…` against the real title. It
  needs no permission, cannot be blocked or switched off, and is what an agent
  actually sees in a background tab. The original title is captured in a ref so
  a flash interrupted mid-cycle restores the real one, not a half-state.
- **A desktop notification**, when the browser has granted permission, the
  agent has not switched them off, *and* `document.hidden`. With the page in
  front the call band and the ring tone already do the job. It carries a `tag`,
  so a second call replaces the first instead of stacking, and clicking it
  focuses the window.

**On the switch.** A page cannot revoke its own notification permission —
once granted, only the user can take it back in browser settings. So "off" is a
preference this app stores (`vsnode.desktop-alerts` in `localStorage`, read and
written inside try/catch because it throws in a private window) and honours
when deciding whether to fire. Turning it back on therefore needs no second
prompt, which is verified: the off → on cycle shows **zero** permission
prompts.

| Browser permission | Stored preference | Menu row |
| --- | --- | --- |
| default | — | Turn on desktop alerts |
| granted | on (default) | Turn off desktop alerts |
| granted | off | Turn on desktop alerts — no prompt |
| denied | — | Desktop alerts, disabled: "Blocked in your browser settings" |

#### The header menu

Alerts and Sign out used to sit in the bar as two more controls competing with
the thing that matters, the line itself. Both are account-level actions, so the
line group became the trigger and they moved behind it — `aria-haspopup="menu"`,
`aria-expanded`, `role="menu"`, and the alerts row as `menuitemcheckbox` with
`aria-checked`.

**It opens on hover**, and still opens on click. Hover alone would make it
unreachable on a phone and awkward from the keyboard, so the click path was
kept rather than replaced. The hover handlers are gated behind
`(hover: hover) and (pointer: fine)` — a phone reports `hover: none`, and a
menu opening on a simulated hover would fight the tap that follows. Verified:
on a 390px touch viewport a synthetic `mouseenter` does nothing and a tap
opens it.

Closing on hover is delayed by 220ms, and the menu carries a `::before` bridge
over the 8px gap to the trigger, so travelling down into it never leaves the
wrapper's subtree. Without one, the pointer crosses dead space and the menu
snaps shut on the way to the thing you were reaching for.

It also closes on Esc (returning focus to the trigger), on a click anywhere
outside, and on a second click of the trigger. Opening moves focus to the first
enabled item, so a disabled "blocked" row is skipped rather than trapping the
keyboard.

The menu is anchored `right: 0` to the line wrapper, which is right for a
trigger at the right end of the header. Once the header wraps the trigger sits
near the left, and a right-anchored menu ran off the **left** edge — measured
at `left: -51px` on a 390px screen. Below 760px it anchors `left: 0` with a
`calc(100vw - gutter*2)` cap instead.

#### The console's stat cards

Each card is a 2×2 grid: label and number in the left column, "View all →"
spanning both rows in a right-hand column, centred against the gap between
them. It used to sit on its own line under the number at `opacity: 0`, which
reserved a full line of height on every card whether or not anyone was
hovering — moving it beside the number took the card from ~122px to 86px.

It stays in the layout at `opacity: 0` rather than `display: none`, so the
column keeps its width and nothing shifts sideways as it fades in. Verified:
hovering changes the border and the link's opacity, and nothing else — all four
cards stay 86px and the number does not move.

The link is hidden below 1024px and on any touch device. The reserved column
only fits while a card is about 230px wide; at 768px the four columns are
~170px each and the label wrapped against the link, pushing the card back up to
106px — taller than before the change. Below that the card is still clickable
and still lifts and colours its border on hover.

#### The history page's filter chips

Each chip carries a status dot in the same hue as the matching stat card, so
the filters and the counters read as one system. The colour modifier comes from
the filter key (`chip-ringing`, `chip-missed`…), and the values are copied from
the `.stat-*` rules rather than the palette tokens — the ringing card uses
`#F79009`, not `--orange`. `All calls` has no dot, because it is not a status.

`.chip-on .chip-dot` is white: the selected chip is filled with the navy→plum
gradient, so the navy and plum dots would otherwise disappear into it.

They stayed as six separate wrapping pills rather than becoming one segmented
control like the console's switcher. Six segments need roughly 400px, and at
320px there is only ~252px inside the card — the pill would break apart
mid-control, which reads as broken in a way separate chips do not. The two
controls are different shapes of problem: three items against six.

#### Search

Both tables have a search field, filtering in the browser: the pages already
hold the whole call list from polling, so there is nothing to ask the server
for and no reason to debounce a few hundred rows. `matchesQuery` in
`lib/call-filter.ts` has two modes:

- A query that is basically a number is compared **digit to digit** against
  both ends of the call, so `98765` finds `+91 98765 43210`. Without that the
  spaces and the plus would make it miss.
- Anything else is a substring match over the number, status, derived bucket
  and hangup cause — so `missed` works even though it is computed rather than
  stored, and `no answer` matches on the cause.

Two behaviours worth keeping:

- **Searching lifts the `Recent` 10-row cap.** Inside a capped view a search
  would quietly skip matches further down the list, which is the opposite of
  what a search is for. The field reports `n of m` so the scope is visible.
- **The history page's chip counts stay as totals**, not search results. A chip
  reading "Handled 0" mid-search would say "there are none" when it means "none
  match what you typed".

On narrow screens the field wraps onto its own full-width row rather than
sharing with the switcher — `flex: 1 1 200px` with a matching `min-width`. With
only `flex: 1` it lost the space fight to the fixed-width pill and measured
105px at 390px wide and 34px at 320px, which is the icon and nothing else.

#### Why the two tables stack at different widths

The history table carries an inline audio player and needs about 950px —
shrinking the player to 110px still left it 190px short at 768px, so below
tablet landscape it cannot stay a table. The console table only has a compact
"Play" link, needs about 765px, and stays a proper table down to 768px, which
is where most people will actually see it on a laptop or in a split window.

Expressing that in CSS alone would mean two near-identical blocks of stacking
rules kept in sync by hand. Instead `CallsTable.tsx` watches the threshold
belonging to its own mode (`STACK_BELOW` at the top of that file) via
`useMediaQuery`, and adds `.stacked` to the table wrapper. The stacking rules
then live in `styles.css` exactly once, as plain class selectors with no media
query at all. To change a threshold, edit `STACK_BELOW` — not the CSS.

Two notes for anyone editing them:

- **The `.98` suffixes are not superstition.** Measured here at an emulated
  767px viewport with `devicePixelRatio` 2.0000000298, `max-width: 767px`
  evaluated **false** while `max-width: 768px` was true — the viewport is a
  fraction over the integer. Fractional ratios are normal with Windows display
  scaling, so an integer `max-width` can leave a one-pixel hole where no
  breakpoint applies.
- **The stacked table reads its headings from `data-label`** on each `<td>`,
  set in `CallsTable.tsx`. Adding a column means adding its label too, or that
  cell will stack with no heading.

Verified with no horizontal overflow, nothing clipped and nothing off-screen
at 2560, 1920, 1440, 1366, 1100, 1024, 1000, 820, 768, 767, 740×360, 600, 414,
390, 375, 360 and 320.

### Still open, in code terms

The list a client reads is near the top of this file. The same items,
with the detail that matters to whoever fixes them:

- **The SIP password reaches the browser.** `/api/session` returns the Plivo
  endpoint credentials, because the Browser SDK has to register with them
  client-side. Anyone who knows the dashboard password can read them. The
  fix is a short-lived JWT handed back at sign-in, not a credential.
- **Call history uses a single JSON file.** Calls are kept until the data is
  removed administratively. Back up the data directory and agree on a
  retention period before introducing automatic expiry.
- **One Plivo endpoint, so one agent at a time.** Individual accounts and the
  audit trails now exist (`data/users.json`, `logins.json`, `contact-log.json`),
  but a desk of agents still needs an endpoint per agent before the console
  can ring in more than one browser.
- **Sessions live in memory, so a restart signs everybody out.**
  `server/index.ts` calls `session()` with no `store`, which means
  express-session's default `MemoryStore`. Every `systemctl restart`
  therefore drops every agent mid-shift, and a signed-out tab is an
  unregistered tab, so inbound calls stop ringing until someone logs back
  in. `SESSION_SECRET` does not change this. Production wants a real store
  (Redis, or a file-backed one) before the line carries customers.
- **Recording is on by default** (`RECORD_CALLS=true`), with the announcement
  in `RECORDING_ANNOUNCEMENT` spoken before the legs are joined. Do not switch
  it off without legal advice — see the recording section above.
### Deploying

`npm run build` emits `client/dist`, which `server/index.ts` serves itself —
one port, no proxy, no CORS. On a real host you need a Node runtime (the PHP
build only needs PHP), a process manager such as pm2 or a systemd unit, and a
reverse proxy terminating TLS in front of it. Set `SESSION_SECRET` and
`PUBLIC_URL` there, and keep `.env` out of version control.
