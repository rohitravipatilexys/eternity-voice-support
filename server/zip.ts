/**
 * A ZIP writer, stored (uncompressed), streamed to disk.
 *
 * No dependency. The archive holds MP3s, which are already compressed —
 * deflating them again would spend CPU to save a percent or two — and once
 * compression is off, a ZIP is three small headers and the bytes. zlib.crc32
 * (Node 20.15+) supplies the one piece that would otherwise need a lookup
 * table of its own.
 *
 * Entries are written as they arrive and only the central directory is kept
 * in memory, so a four-gigabyte archive costs one recording's worth of RAM.
 *
 * Deliberately NOT zip64: no 8-byte sizes, no 64-bit central directory. That
 * caps an archive at 4GB and 65,535 entries, which is far past a month of
 * this console's traffic — and the caller is told the limit rather than being
 * handed an archive that silently wraps. Adding zip64 later means two extra
 * records; it is not worth carrying until something needs it.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

/** What a non-zip64 archive can describe. */
export const MAX_BYTES = 0xffffffff;
export const MAX_ENTRIES = 0xffff;

/**
 * MS-DOS time, which is what a ZIP stores: two-second resolution, and years
 * counted from 1980. Anything before 1980 cannot be represented, so it is
 * clamped rather than wrapped into a date in the future.
 */
function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const time =
    (Math.floor(date.getSeconds() / 2) & 0x1f) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getHours() & 0x1f) << 11);
  const day =
    (date.getDate() & 0x1f) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (((year - 1980) & 0x7f) << 9);
  return { time, day };
}

interface ZipEntry {
  nameBytes: Buffer;
  crc: number;
  size: number;
  time: number;
  day: number;
  localOffset: number;
}

export class ZipWriter {
  declare stream: fs.WriteStream;
  declare entries: ZipEntry[];
  declare offset: number;
  declare failed: Error | null;

  constructor(filePath) {
    this.stream = fs.createWriteStream(filePath);
    this.entries = [];
    this.offset = 0;
    this.failed = null;
    this.stream.on('error', (err) => {
      this.failed = err;
    });
  }

  /** Back-pressure: wait when the kernel buffer is full rather than growing it. */
  write(buffer) {
    this.offset += buffer.length;
    if (this.stream.write(buffer)) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      this.stream.once('drain', resolve);
      this.stream.once('error', reject);
    });
  }

  /**
   * One file. `name` is the path inside the archive, always with forward
   * slashes — a backslash is a legal filename character on Unix, so a
   * Windows-style separator here produces one file with an odd name rather
   * than a folder.
   */
  async addFile(name, data, modified = new Date()) {
    if (this.failed) throw this.failed;
    if (this.entries.length >= MAX_ENTRIES) {
      throw new Error(`A ZIP cannot hold more than ${MAX_ENTRIES} files.`);
    }

    const body = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const nameBytes = Buffer.from(String(name).replace(/\\/g, '/'), 'utf8');
    const crc = zlib.crc32(body);
    const { time, day } = dosDateTime(modified);

    if (this.offset + body.length + nameBytes.length + 30 > MAX_BYTES) {
      throw new Error('That selection is larger than a ZIP file can hold (4GB).');
    }

    const header = Buffer.alloc(30);
    header.writeUInt32LE(LOCAL_SIG, 0);
    header.writeUInt16LE(20, 4); // version needed
    header.writeUInt16LE(0x0800, 6); // UTF-8 names
    header.writeUInt16LE(0, 8); // stored
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(day, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(body.length, 18);
    header.writeUInt32LE(body.length, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    header.writeUInt16LE(0, 28); // no extra field

    const localOffset = this.offset;
    await this.write(header);
    await this.write(nameBytes);
    await this.write(body);

    this.entries.push({ nameBytes, crc, size: body.length, time, day, localOffset });
  }

  /** Writes the central directory and closes the file. */
  async close() {
    if (this.failed) throw this.failed;

    const directoryOffset = this.offset;

    for (const entry of this.entries) {
      const record = Buffer.alloc(46);
      record.writeUInt32LE(CENTRAL_SIG, 0);
      record.writeUInt16LE(20, 4); // version made by
      record.writeUInt16LE(20, 6); // version needed
      record.writeUInt16LE(0x0800, 8);
      record.writeUInt16LE(0, 10); // stored
      record.writeUInt16LE(entry.time, 12);
      record.writeUInt16LE(entry.day, 14);
      record.writeUInt32LE(entry.crc, 16);
      record.writeUInt32LE(entry.size, 20);
      record.writeUInt32LE(entry.size, 24);
      record.writeUInt16LE(entry.nameBytes.length, 28);
      record.writeUInt16LE(0, 30); // extra
      record.writeUInt16LE(0, 32); // comment
      record.writeUInt16LE(0, 34); // disk
      record.writeUInt16LE(0, 36); // internal attrs
      record.writeUInt32LE(0, 38); // external attrs
      record.writeUInt32LE(entry.localOffset, 42);

      await this.write(record);
      await this.write(entry.nameBytes);
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(EOCD_SIG, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(this.entries.length, 8);
    eocd.writeUInt16LE(this.entries.length, 10);
    eocd.writeUInt32LE(this.offset - directoryOffset, 12);
    eocd.writeUInt32LE(directoryOffset, 16);
    eocd.writeUInt16LE(0, 20);
    await this.write(eocd);

    const total = this.offset;
    await new Promise<void>((resolve, reject) => {
      this.stream.end((err) => (err ? reject(err) : resolve()));
    });

    return { bytes: total, files: this.entries.length };
  }

  /** Abandon a half-written archive without leaving it on disk. */
  destroy() {
    try {
      this.stream.destroy();
    } catch {
      /* already gone */
    }
  }
}
