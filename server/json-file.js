/**
 * A JSON file that several async handlers can safely write to.
 *
 * Node serves everything from one process, so the race is not between
 * processes the way it is for the PHP build's flock() — it is between
 * interleaved async handlers. A promise chain serialises them; writing to a
 * temp file and renaming means a crash halfway through leaves the previous
 * file intact rather than a truncated one.
 *
 * The file is resolved per call rather than captured once, so config can be
 * pointed somewhere else in a test without rebuilding the store.
 *
 * store.js predates this and still carries its own copy of the same three
 * functions. Folding it in here is a tidy-up worth doing, but not in the same
 * change as a new feature: the call store is written by live webhook traffic,
 * and a mistake there loses call history.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export function jsonFile(fileFor) {
  /** Tail of the promise chain — every mutation queues behind the last one. */
  let queue = Promise.resolve();

  function ensureDir(file) {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  async function read() {
    try {
      const raw = await fsp.readFile(fileFor(), 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      // missing or corrupt: start clean rather than taking the app down
      return {};
    }
  }

  async function write(data) {
    const file = fileFor();
    ensureDir(file);
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fsp.rename(tmp, file);
  }

  /** Read-modify-write, serialised. `mutator` gets the object and returns it. */
  function mutate(mutator) {
    const next = queue.then(async () => {
      const data = await read();
      const updated = (await mutator(data)) || data;
      await write(updated);
      return updated;
    });
    // keep the chain alive even if one mutation throws
    queue = next.catch(() => {});
    return next;
  }

  return { read, mutate };
}
