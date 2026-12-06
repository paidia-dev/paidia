/**
 * A store-only ZIP archive (docs/plan.md D91): the Download control's file. Each entry is
 * written as it is, with its CRC-32 and no compression, names in UTF-8, so a project of a few
 * source files needs no deflate and no dependency. No ZIP64: at most 65535 entries of under
 * 4 GiB in all, which a project is nowhere near.
 */

const TABLE = /* @__PURE__ */ (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The CRC-32 (IEEE 802.3, as ZIP and gzip use it) of `bytes`. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** One file of an archive: its path with `/` between directories, and its content. */
export interface ZipFile {
  readonly name: string;
  readonly data: string | Uint8Array;
}

/** The DOS date and time of `date`, which ZIP stores (local time, two-second steps, from 1980). */
function dosTime(date: Date): { time: number; day: number } {
  const year = Math.max(date.getFullYear(), 1980) - 1980;
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/**
 * The archive of `files`, in order. A name is a relative path: no empty part, no `.` or `..`, no
 * backslash, none twice (a `RangeError` says which), so extracting it cannot leave its folder.
 */
export function zip(files: readonly ZipFile[], date: Date = new Date()): Uint8Array<ArrayBuffer> {
  if (files.length > 0xffff) throw new RangeError("a ZIP archive holds at most 65535 files");
  const encoder = new TextEncoder();
  const { time, day } = dosTime(date);
  const seen = new Set<string>();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = file.name;
    if (
      name === "" ||
      name.includes("\\") ||
      name.includes("\0") ||
      name.split("/").some((part) => part === "" || part === "." || part === "..")
    )
      throw new RangeError(`"${name}" is not a relative path`);
    if (seen.has(name)) throw new RangeError(`"${name}" is in the archive twice`);
    seen.add(name);
    const path = encoder.encode(name);
    const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(data);
    // Version 2.0, flag bit 11: the name is UTF-8.
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(10, time, true);
    local.setUint16(12, day, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, path.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, day, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, path.length, true);
    entry.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), path, data);
    directory.push(new Uint8Array(entry.buffer), path);
    offset += 30 + path.length + data.length;
  }
  const size = directory.reduce((n, part) => n + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...directory, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
