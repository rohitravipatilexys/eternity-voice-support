/**
 * Fill the call store with believable dummy calls, for testing pagination,
 * search, the filters and the stacked layouts without placing real calls.
 *
 *   node --import tsx scripts/seed-demo.ts            60 demo calls
 *   node --import tsx scripts/seed-demo.ts 150        150 of them
 *   node --import tsx scripts/seed-demo.ts --clear    remove ONLY the demo calls
 *   node --import tsx scripts/seed-demo.ts --clear-all  empty the store completely
 *
 * Every record it writes has a uuid starting "demo-", which is what makes
 * --clear safe to run against a store that also holds real calls.
 *
 * It writes through the same store module the server uses, so the file is
 * replaced atomically and the 200-record cap still applies. Avoid running it
 * while a real call is in progress: the server is a separate process, so the
 * two could overwrite each other's change.
 */
import type { CallRecord } from '../shared/contracts.ts';
import { config } from '../server/config.ts';
import { getCalls, upsertCall } from '../server/store.ts';

const DEMO_PREFIX = 'demo-';

/* Weighted so the table looks like a real day rather than one status repeated.
   Each entry is [status, weight]. */
const OUTCOMES: [string, number][] = [
  ['completed', 50],
  ['no-answer', 14],
  ['ringing', 12],
  ['busy', 8],
  ['failed', 6],
  ['in-progress', 5],
  ['rejected', 5],
];

const CAUSES = {
  completed: 'Normal Hangup',
  'no-answer': 'No Answer',
  busy: 'User Busy',
  failed: 'Normal Unspecified',
  rejected: 'Call Rejected',
  ringing: null,
  'in-progress': null,
};

const TOTAL_WEIGHT = OUTCOMES.reduce((sum, [, w]) => sum + w, 0);

function pickOutcome() {
  let roll = Math.random() * TOTAL_WEIGHT;
  for (const [status, weight] of OUTCOMES) {
    roll -= weight;
    if (roll <= 0) return status;
  }
  return 'completed';
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** An Indian mobile that is clearly fake: the 98765 / 99000 test ranges. */
function randomFrom() {
  const prefix = Math.random() < 0.5 ? '98765' : '99000';
  return `+91${prefix}${String(randomInt(0, 99999)).padStart(5, '0')}`;
}

/**
 * Build one record whose fields agree with each other — a completed call has
 * an answer time and a duration, a missed one has neither. Without that the
 * table fills with "—" and tells you nothing about how it really looks.
 */
function makeCall(index, total, spreadMinutes) {
  const status = pickOutcome();
  const answered = status === 'completed' || status === 'in-progress';

  // Spread evenly backwards from now, newest first, with a little jitter so
  // several calls can share a minute the way they do in real traffic. The
  // spread has to cross day boundaries — the history page formats Started as a
  // date, and a batch that all landed in one hour would never exercise it.
  const step = spreadMinutes / Math.max(1, total - 1);
  const minutesAgo = Math.round(index * step) + randomInt(0, 4);
  const startedAt = new Date(Date.now() - minutesAgo * 60_000);

  const ringSeconds = randomInt(2, 18);
  const talkSeconds = answered ? randomInt(25, 480) : 0;

  const answeredAt = answered ? new Date(startedAt.getTime() + ringSeconds * 1000) : null;
  const live = status === 'ringing' || status === 'in-progress';
  const endedAt = live ? null : new Date(startedAt.getTime() + (ringSeconds + talkSeconds) * 1000);

  const outbound = Math.random() < 0.2;
  const supportNumber = config.number || '+911234567890';

  const call: CallRecord = {
    uuid: `${DEMO_PREFIX}${String(index + 1).padStart(4, '0')}`,
    from: outbound ? supportNumber : randomFrom(),
    to: outbound ? randomFrom() : supportNumber,
    direction: outbound ? 'outbound' : 'inbound',
    status,
    startedAt: startedAt.toISOString(),
    answeredAt: answeredAt ? answeredAt.toISOString() : null,
    endedAt: endedAt ? endedAt.toISOString() : null,
    hangupCause: live ? null : CAUSES[status],
    durationSec: endedAt ? ringSeconds + talkSeconds : null,
  };

  // Roughly half of the answered-and-finished calls carry a recording. The URL
  // is on a plivo.com host so it survives the recording proxy's host check —
  // playing it will fail, which is expected for a fake.
  if (status === 'completed' && Math.random() < 0.5) {
    call.recordingUrl = `https://media.plivo.com/v1/Account/DEMO/Recording/${call.uuid}.mp3`;
    call.recordingId = call.uuid;
    call.recordingSeconds = talkSeconds;
  }

  return call;
}

/* ------------------------------------------------------------------ run */

const args = process.argv.slice(2);
const clearDemo = args.includes('--clear');
const clearAll = args.includes('--clear-all');
const count = Number(args.find((a) => /^\d+$/.test(a)) || 60);

async function removeCalls(predicate, label) {
  const calls = await getCalls();
  const doomed = Object.keys(calls).filter(predicate);
  if (doomed.length === 0) {
    console.log(`Nothing to remove (${label}).`);
    return;
  }
  // upsertCall cannot delete, so rewrite the survivors through the same
  // atomic path the store uses.
  const { writeFile, rename } = await import('node:fs/promises');
  const kept = {};
  for (const [uuid, call] of Object.entries(calls)) {
    if (!predicate(uuid)) kept[uuid] = call;
  }
  const tmp = `${config.dataFile}.seed.tmp`;
  await writeFile(tmp, JSON.stringify(kept, null, 2), 'utf8');
  await rename(tmp, config.dataFile);
  console.log(`Removed ${doomed.length} ${label}; ${Object.keys(kept).length} left.`);
}

if (clearAll) {
  await removeCalls(() => true, 'calls');
} else if (clearDemo) {
  await removeCalls((uuid) => uuid.startsWith(DEMO_PREFIX), 'demo calls');
} else {
  // Three days back, so the Started column shows more than one date.
  const spreadMinutes = 3 * 24 * 60;
  for (let i = 0; i < count; i += 1) {
    await upsertCall(`${DEMO_PREFIX}${String(i + 1).padStart(4, '0')}`, makeCall(i, count, spreadMinutes));
  }

  const stored = await getCalls();
  const demo = Object.keys(stored).filter((u) => u.startsWith(DEMO_PREFIX)).length;
  const recorded = Object.values(stored).filter((c) => c.recordingUrl).length;

  console.log(`Seeded ${count} demo calls (${demo} in the store, ${recorded} with recordings).`);
  console.log(`Store now holds ${Object.keys(stored).length} records — ${Math.ceil(Object.keys(stored).length / 25)} pages at 25 a page.`);
  console.log('Remove them again with:  npm run seed:clear');
}
