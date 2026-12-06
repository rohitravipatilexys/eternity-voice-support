/**
 * One call-history fetch at a time.
 *
 * The two-second poll, a tab becoming visible, and a manual refresh can all
 * ask at once. A second ask while the first is still out becomes a single
 * follow-up, so an older response cannot arrive last and walk the cursor
 * backwards. The epoch lets a response be dropped when it belongs to a
 * session or polling run that has already ended.
 */
export function createRefreshQueue() {
  let busy = false;
  let followUp = false;
  let epoch = 0;

  function request(work) {
    if (busy) {
      followUp = true;
      return Promise.resolve();
    }
    busy = true;
    return drain(work);
  }

  async function drain(work) {
    try {
      do {
        followUp = false;
        const started = epoch;
        try {
          await work(started);
        } catch {
          // A failed fetch has to release the queue or the next tick never runs.
        }
      } while (followUp);
    } finally {
      busy = false;
      if (followUp) {
        followUp = false;
        void request(work);
      }
    }
  }

  return {
    epoch() {
      return epoch;
    },
    bump() {
      epoch += 1;
    },
    request,
  };
}
