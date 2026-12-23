// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { blobName } from "./blobs.ts";

const hash = "ab".repeat(32);

describe("blobName", () => {
  it("keeps the file's extension, lowercased, and a part's too", () => {
    expect(blobName(hash, "server.js")).toBe(`${hash}.js`);
    expect(blobName(hash, "data/big.wasm.part3")).toBe(`${hash}.wasm`);
    expect(blobName(hash, "Lib.SO")).toBe(`${hash}.so`);
    // nginx knows no `.mjs`.
    expect(blobName(hash, "pyodide.mjs.part0")).toBe(`${hash}.js`);
  });

  it("names a file without an extension by its hash", () => {
    expect(blobName(hash, "data/rootfs")).toBe(hash);
    expect(blobName(hash, "a.b/rootfs.part0")).toBe(hash);
  });
});
