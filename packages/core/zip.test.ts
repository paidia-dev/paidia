import { describe, expect, it } from "vitest";
import { crc32, zip } from "./zip.ts";

/** What a ZIP reader sees: the entries of the central directory, each with its stored bytes checked. */
function read(bytes: Uint8Array): { name: string; text: string }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const out: { name: string; text: string }[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    // The local header repeats the name; the data follows it.
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    expect(method).toBe(0);
    expect(crc32(data)).toBe(crc);
    out.push({ name, text: decoder.decode(data) });
    at += 46 + nameLength;
  }
  return out;
}

describe("zip", () => {
  it("has the CRC-32 every ZIP reader computes", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("stores each file as it is, under its UTF-8 name, in order", () => {
    const archive = zip(
      [
        { name: "main.echo", data: "hallo wörld ✓\n" },
        { name: "project/Cargo.toml", data: new TextEncoder().encode("[package]") },
        { name: "empty", data: "" },
      ],
      new Date(2026, 11, 6, 12, 30, 10),
    );
    expect(read(archive)).toEqual([
      { name: "main.echo", text: "hallo wörld ✓\n" },
      { name: "project/Cargo.toml", text: "[package]" },
      { name: "empty", text: "" },
    ]);
  });

  it("refuses a name that could leave its folder, and a name twice", () => {
    for (const name of ["", "/etc/passwd", "../x", "a/../b", "a//b", "a\\b", "./a"])
      expect(() => zip([{ name, data: "" }])).toThrow(RangeError);
    expect(() =>
      zip([
        { name: "a", data: "" },
        { name: "a", data: "" },
      ]),
    ).toThrow(/twice/);
  });
});
