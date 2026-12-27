import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { unpacked, unpackedSync } from "./stored.ts";

it("refuses gzip with something after its stream, as a browser does", async () => {
  const [one, two] = [gzipSync("one "), gzipSync("two")];
  const how = { encoding: "gzip", decoded: 4 } as const;
  expect(await (await unpacked(new Blob([one]), how)).text()).toBe("one ");
  for (const [more, decoded] of [
    [two, 7],
    // Node passes over zeros.
    [new Uint8Array(8), 4],
  ] as const) {
    const file = Buffer.concat([one, more]);
    const why = "something follows its gzip stream, which a browser refuses";
    await expect(unpacked(new Blob([file]), { ...how, decoded })).rejects.toThrow(why);
    expect(() => unpackedSync(file, { ...how, decoded })).toThrow(why);
  }
});
