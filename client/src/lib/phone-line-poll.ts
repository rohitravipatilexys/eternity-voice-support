/**
 * Poll that claims, renews, or yields this tab's phone-line lease.
 *
 * Only one phone-line request is on the wire at a time. Take over does not
 * send while a claim is still outstanding: that claim can arrive after a
 * later release and take a line the agent already declined. The response
 * from an older run never updates the screen or schedules another poll.
 * The next request is sent only after the current one has settled, and only
 * if it is still what the agent wants.
 *
 * Giving the line up waits for that outstanding request, then releases, and
 * only then watches. A failed release is retried. Watch renews a lease this
 * tab already holds, so sending it before the release is acknowledged turns
 * "stay on standby" into ownership. A second release is safe when the first
 * one did land and only the response was lost.
 */
import type { PhoneLineAction, PhoneLineState } from '../../../shared/contracts.ts';

const DEFAULT_LEASE_MS = 3 * 60 * 1000;
const HEARTBEATS_BEFORE_DROP = 3;
const POLL_MS = 1500;
const RELEASE_RETRY_MS = 400;
const RELEASE_RETRY_MAX_MS = 5000;

type ReportedLine = PhoneLineState | 'unavailable';

export interface PhoneLinePoll {
  /** First claim. A reload keeps claiming for one lease unless the agent yields. */
  start(): void;
  /** Drop the loop, including a release retry. An in-flight yield will not restart it. */
  stop(): void;
  /**
   * Stop, let the one outstanding request settle, release until the server
   * acknowledges it, then watch. Take over asked for during the retry is
   * sent after that acknowledgement, not before.
   */
  yieldToWatch(): Promise<void>;
  /** Ask for the line. Waits out any request already on the wire. */
  seekTakeover(): void;
}

export function createPhoneLinePoll(opts: {
  post: (action: PhoneLineAction) => Promise<{ state: PhoneLineState; leaseMs?: number }>;
  onState: (state: ReportedLine) => void;
  onUnauthorised: () => void;
  isBusy: () => boolean;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancelSchedule?: (timer: unknown) => void;
  now?: () => number;
}): PhoneLinePoll {
  const schedule = opts.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancelSchedule = opts.cancelSchedule ?? ((timer: unknown) => {
    clearTimeout(timer as ReturnType<typeof setTimeout>);
  });
  const now = opts.now ?? (() => Date.now());

  let stopped = false;
  let epoch = 0;
  let timer: unknown = null;
  let wakeSleep: (() => void) | null = null;
  let failures = 0;
  let held = false;
  let openingUntil = 0;
  let leaseMs = DEFAULT_LEASE_MS;
  let action: PhoneLineAction = 'claim';
  /* Set for the whole time this tab has declined the line. The opening
     claim window stays in force until then, so a reload can still reclaim
     the lease the previous page had not released yet. */
  let observeOnly = false;
  let pendingTakeover = false;
  let releasing = false;
  let yielding: Promise<void> | null = null;
  let running: Promise<void> | null = null;

  function sleep(ms: number) {
    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        timer = null;
        wakeSleep = null;
        resolve();
      };
      wakeSleep = finish;
      timer = schedule(finish, ms);
    });
  }

  function wake() {
    if (timer != null) {
      const pending = timer;
      timer = null;
      cancelSchedule(pending);
    }
    if (wakeSleep) wakeSleep();
  }

  function show(state: ReportedLine) {
    if (opts.isBusy() && (state === 'standby' || state === 'unavailable' || state === 'disconnect')) return;
    opts.onState(state);
  }

  function ensureLoop() {
    if (running || stopped) return;
    const job = loop();
    running = job;
    void job.finally(() => {
      if (running === job) running = null;
    });
  }

  async function loop() {
    while (!stopped) {
      const gen = epoch;
      let body: { state: PhoneLineState; leaseMs?: number };
      try {
        body = await opts.post(action);
      } catch (err) {
        if (stopped || gen !== epoch) return;
        if (err && err.status === 401) {
          stopped = true;
          opts.onUnauthorised();
          return;
        }
        failures += 1;
        if (failures >= HEARTBEATS_BEFORE_DROP) show('unavailable');
        await sleep(POLL_MS);
        if (stopped || gen !== epoch) return;
        continue;
      }

      if (stopped || gen !== epoch) return;
      failures = 0;
      if (body.leaseMs) leaseMs = body.leaseMs;
      const state = body.state;
      let pace = POLL_MS;

      if (state === 'active') {
        held = true;
        openingUntil = 0;
        action = 'watch';
        opts.onState('active');
      } else if (state === 'disconnect') {
        if (opts.isBusy()) {
          action = 'watch';
        } else {
          show('disconnect');
          return;
        }
      } else if (state === 'waiting') {
        action = 'takeover';
        show('waiting');
      } else if (state === 'standby') {
        if (observeOnly) {
          action = 'watch';
          show('standby');
        } else if (action === 'takeover') {
          show('standby');
        } else if (held && action !== 'claim') {
          // Lease lapsed. Ask again before logging out of Plivo.
          action = 'claim';
          pace = 0;
        } else if (held) {
          held = false;
          action = 'watch';
          show('standby');
        } else if (!openingUntil || now() < openingUntil) {
          // A reload's first claim can lose to the previous page's lease.
          // Keep claiming for one lease so the release on pagehide wins.
          if (!openingUntil) openingUntil = now() + leaseMs;
          action = 'claim';
          show('standby');
        } else {
          action = 'watch';
          show('standby');
        }
      } else {
        show(state);
      }

      if (stopped || gen !== epoch) return;
      if (pace === 0) continue;
      await sleep(pace);
      if (stopped || gen !== epoch) return;
    }
  }

  function startTakeover() {
    pendingTakeover = false;
    observeOnly = false;
    openingUntil = 0;
    failures = 0;
    action = 'takeover';
    ensureLoop();
  }

  async function releaseUntilAck() {
    let waitMs = RELEASE_RETRY_MS;
    while (!stopped) {
      try {
        await opts.post('release');
        return !stopped;
      } catch (err) {
        if (stopped) return false;
        if (err && err.status === 401) {
          stopped = true;
          opts.onUnauthorised();
          return false;
        }
        await sleep(waitMs);
        waitMs = Math.min(waitMs * 2, RELEASE_RETRY_MAX_MS);
      }
    }
    return false;
  }

  return {
    start() {
      stopped = false;
      pendingTakeover = false;
      observeOnly = false;
      openingUntil = 0;
      held = false;
      failures = 0;
      action = 'claim';
      ensureLoop();
    },

    stop() {
      stopped = true;
      pendingTakeover = false;
      epoch += 1;
      wake();
    },

    seekTakeover() {
      pendingTakeover = true;
      if (releasing) return;
      const gen = ++epoch;
      wake();
      const wait = running ?? Promise.resolve();
      void wait.then(() => {
        if (stopped || releasing || gen !== epoch || !pendingTakeover) return;
        startTakeover();
      });
    },

    yieldToWatch() {
      if (yielding) return yielding;
      pendingTakeover = false;
      observeOnly = true;
      openingUntil = now() - 1;
      releasing = true;
      epoch += 1;
      wake();
      const wait = running ?? Promise.resolve();
      yielding = (async () => {
        try {
          await wait;
          if (stopped) return;
          const acked = await releaseUntilAck();
          if (!acked || stopped) return;
          releasing = false;
          if (pendingTakeover) {
            startTakeover();
            return;
          }
          failures = 0;
          action = 'watch';
          ensureLoop();
        } finally {
          releasing = false;
          yielding = null;
        }
      })();
      return yielding;
    },
  };
}
