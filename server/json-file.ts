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
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export function jsonFile<T extends object>(fileFor: () => string) {
  /** Tail of the promise chain — every mutation queues behind the last one. */
  let queue: Promise<unknown> = Promise.resolve();

  function ensureDir(file) {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  async function read(): Promise<Record<string, T>> {
    try {
      const raw = await fsp.readFile(fileFor(), 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON store must contain an object');
      }
      return parsed;
    } catch (error) {
      // A missing file is a new store. Anything else must not be written
      // back as {}, which is how a torn read used to wipe the accounts.
      if (error.code === 'ENOENT') return {};
      throw error;
    }
  }

  async function write(data: Record<string, T>) {
    const file = fileFor();
    ensureDir(file);
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fsp.rename(tmp, file);
  }

  /** Read-modify-write, serialised. `mutator` gets the object and returns it. */
  function mutate(mutator: (data: Record<string, T>) => Record<string, T> | void | Promise<Record<string, T> | void>) {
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

  /** Resolves when every queued write has finished, including a failed one. */
  function idle() {
    return queue;
  }

  return { read, mutate, idle };
}
