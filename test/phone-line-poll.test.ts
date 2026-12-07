import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PhoneLineAction, PhoneLineState } from '../shared/contracts.ts';
import { createPhoneLinePoll } from '../client/src/lib/phone-line-poll.ts';
import { resetPhoneLine, updatePhoneLine } from '../server/phone-line.ts';

interface Slot {
  action: PhoneLineAction;
  resolve: (body: { state: PhoneLineState; leaseMs?: number }) => void;
  reject: (err: Error) => void;
  settled: boolean;
}

/** One drain covers the promise reactions the poll chains together. */
function tick() {
  return new Promise((resolve) => setImmediate(resolve));
}

function setup() {
  const queue: Slot[] = [];
  const states: string[] = [];
  const timers = new Map<number, () => void>();
  let timerSeq = 0;
  const poll = createPhoneLinePoll({
    post: (action) => new Promise((resolve, reject) => {
      const slot: Slot = {
        action,
        settled: false,
        resolve: (body) => {
          slot.settled = true;
          resolve(body);
        },
        reject: (err) => {
          slot.settled = true;
          reject(err);
        },
      };
      queue.push(slot);
    }),
    onState: (state) => states.push(state),
    onUnauthorised: () => {},
    isBusy: () => false,
    schedule: (fn) => {
      const id = ++timerSeq;
      timers.set(id, fn);
      return id;
    },
    cancelSchedule: (id) => {
      timers.delete(id as number);
    },
  });

  return {
    poll,
    queue,
    states,
    flush() {
      const due = [...timers.values()];
      timers.clear();
      due.forEach((fn) => fn());
    },
  };
}

test('a reload keeps claiming until the agent declines the line', async () => {
  const { poll, queue, flush } = setup();
  poll.start();
  assert.equal(queue[0].action, 'claim');

  queue[0].resolve({ state: 'standby', leaseMs: 180000 });
  await tick();
  flush();
  await tick();

  assert.equal(queue[1].action, 'claim');
});

test('cancelling releases a takeover that landed after the click, then watches', async () => {
  const { poll, queue, states, flush } = setup();
  poll.start();
  queue[0].resolve({ state: 'waiting', leaseMs: 180000 });
  await tick();
  flush();
  await tick();
  assert.equal(queue[1].action, 'takeover');

  const done = poll.yieldToWatch();
  const before = states.length;
  assert.equal(queue.some((entry) => entry.action === 'release'), false);

  // The request already on the wire queues the wait again. It must not be
  // applied, and it must not be the last word: release comes after it.
  queue[1].resolve({ state: 'waiting', leaseMs: 180000 });
  await tick();
  assert.equal(states.length, before);
  assert.equal(queue[2].action, 'release');

  queue[2].resolve({ state: 'standby' });
  await done;
  assert.equal(queue[3].action, 'watch');
});

test('staying on standby releases a claim that won the line, then watches', async () => {
  const { poll, queue, states, flush } = setup();
  poll.start();
  queue[0].resolve({ state: 'standby', leaseMs: 180000 });
  await tick();
  flush();
  await tick();
  assert.equal(queue[1].action, 'claim');

  const done = poll.yieldToWatch();
  assert.equal(queue.some((entry) => entry.action === 'release'), false);

  // The other lease expired under this claim. Ignoring the result would
  // leave this tab owning a line the next watch keeps renewing.
  queue[1].resolve({ state: 'active', leaseMs: 180000 });
  await tick();
  assert.equal(states.includes('active'), false);
  assert.equal(queue[2].action, 'release');

  queue[2].resolve({ state: 'standby' });
  await done;
  assert.equal(queue[3].action, 'watch');

  queue[3].resolve({ state: 'standby', leaseMs: 180000 });
  await tick();
  flush();
  await tick();
  assert.equal(queue[4].action, 'watch');
});

/**
 * Delivers each poll request into the real lease when the test says so.
 * Holding the promise open is what lets a click race an earlier claim.
 */
function wiredServer(t) {
  resetPhoneLine();
  t.after(() => resetPhoneLine());
  const queue: {
    action: PhoneLineAction;
    deliver: (at: number) => PhoneLineState;
    fail: (err: Error) => void;
  }[] = [];
  const states: string[] = [];
  const timers = new Map<number, () => void>();
  let timerSeq = 0;
  let unauthorised = 0;
  const poll = createPhoneLinePoll({
    post: (action) => new Promise((resolve, reject) => {
      queue.push({
        action,
        deliver: (at) => {
          const state = updatePhoneLine('B', action, false, at);
          resolve({ state, leaseMs: 180000 });
          return state;
        },
        fail: (err) => reject(err),
      });
    }),
    onState: (state) => states.push(state),
    onUnauthorised: () => {
      unauthorised += 1;
    },
    isBusy: () => false,
    schedule: (fn) => {
      const id = ++timerSeq;
      timers.set(id, fn);
      return id;
    },
    cancelSchedule: (id) => {
      timers.delete(id as number);
    },
  });
  return {
    poll,
    queue,
    states,
    unauthorised: () => unauthorised,
    flush() {
      const due = [...timers.values()];
      timers.clear();
      due.forEach((fn) => fn());
    },
  };
}

test('take over waits for the claim already in flight, and cancel leaves the line free', async (t) => {
  const { poll, queue, states } = wiredServer(t);
  updatePhoneLine('A', 'claim', false, 0);

  poll.start();
  poll.seekTakeover();
  assert.deepEqual(queue.map((entry) => entry.action), ['claim']);

  assert.equal(queue[0].deliver(1), 'standby');
  await tick();
  assert.equal(queue[1].action, 'takeover');

  assert.equal(queue[1].deliver(2), 'waiting');
  await tick();
  const done = poll.yieldToWatch();
  await tick();
  assert.equal(queue[2].action, 'release');
  queue[2].deliver(3);
  await done;
  assert.equal(queue[3].action, 'watch');

  // A lets go while B's watch is still undelivered. Watch must not take the
  // free line, and the claim from before cancel must not still be in flight.
  updatePhoneLine('A', 'release', false, 4);
  assert.equal(queue[3].deliver(5), 'standby');
  assert.equal(updatePhoneLine('C', 'claim', false, 6), 'active');
  assert.equal(states.includes('active'), false);
  assert.deepEqual(queue.map((entry) => entry.action), ['claim', 'takeover', 'release', 'watch']);
});

test('a failed release is retried before watch, so a won claim does not stick', async (t) => {
  const { poll, queue, states, flush } = wiredServer(t);
  updatePhoneLine('A', 'claim', false, 0);
  poll.start();
  updatePhoneLine('A', 'release', false, 1);

  const done = poll.yieldToWatch();
  assert.deepEqual(queue.map((entry) => entry.action), ['claim']);
  assert.equal(queue[0].deliver(2), 'active');
  await tick();
  assert.equal(states.includes('active'), false);
  assert.equal(queue[1].action, 'release');

  queue[1].fail(new Error('offline'));
  await tick();
  flush();
  await tick();
  assert.equal(queue[2].action, 'release');

  assert.equal(queue[2].deliver(3), 'standby');
  await done;
  assert.equal(queue[3].action, 'watch');
  assert.equal(queue[3].deliver(4), 'standby');
  await tick();
  assert.equal(states.at(-1), 'standby');
  assert.equal(updatePhoneLine('C', 'claim', false, 5), 'active');
});

test('take over during a release retry is sent only after the release lands', async (t) => {
  const { poll, queue, flush } = wiredServer(t);
  updatePhoneLine('A', 'claim', false, 0);
  poll.start();
  const done = poll.yieldToWatch();
  queue[0].deliver(1);
  await tick();
  queue[1].fail(new Error('offline'));
  await tick();

  poll.seekTakeover();
  assert.equal(queue.at(-1).action, 'release');
  flush();
  await tick();
  assert.equal(queue[2].action, 'release');
  queue[2].deliver(2);
  await done;
  assert.equal(queue[3].action, 'takeover');
});

test('a 401 on release signs the agent out and does not watch', async (t) => {
  const { poll, queue, unauthorised } = wiredServer(t);
  updatePhoneLine('A', 'claim', false, 0);
  poll.start();
  const done = poll.yieldToWatch();
  queue[0].deliver(1);
  await tick();
  const denied = new Error('signed out') as Error & { status?: number };
  denied.status = 401;
  queue[1].fail(denied);
  await done;
  assert.equal(unauthorised(), 1);
  assert.deepEqual(queue.map((entry) => entry.action), ['claim', 'release']);
});
