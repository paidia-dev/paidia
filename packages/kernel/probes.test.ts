import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROBES } from "../protocol/index.ts";
import { missingProbes } from "./probes.ts";

describe("probes", () => {
  it("covers every probe of the manifest", () => {
    expect(missingProbes(PROBES.filter((p) => p !== "jspi"))).toEqual([]);
  });

  it("asks for the string builtins, which an engine without them takes for any import (D190)", () => {
    const older = { validate: (b: BufferSource) => WebAssembly.validate(b) };
    expect(missingProbes(["js-string", "simd"], { WebAssembly: older })).toEqual(["js-string"]);
  });

  it("finds everything missing without WebAssembly", () => {
    expect(missingProbes(["gc", "simd"], {})).toEqual(["gc", "simd"]);
  });

  it("asks each module of the WebAssembly it is given", () => {
    const seen: number[] = [];
    const wasm = {
      validate: (b: BufferSource) => {
        seen.push((b as Uint8Array).byteLength);
        return seen.length !== 2;
      },
    };
    expect(missingProbes(["gc", "exceptions", "jspi"], { WebAssembly: wasm })).toEqual([
      "exceptions",
      "jspi",
    ]);
    expect(missingProbes(["jspi"], { WebAssembly: { ...wasm, Suspending: () => {} } })).toEqual([]);
  });
});

// What runs is chosen by feature, never by the browser's name (D160): nothing in the kernel, the
// core or the frame reads the user agent or the vendor.
it("reads no browser name in the kernel, the core or the frame", () => {
  const root = join(import.meta.dirname, "..");
  const readers = ["kernel", "core", "frame"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.ts$/.test(file) && !file.endsWith(".test.ts"))
      .filter((file) =>
        /\buserAgent(Data)?\b|navigator\.vendor\b/.test(
          readFileSync(join(root, dir, file), "utf8"),
        ),
      )
      .map((file) => `${dir}/${file}`),
  );
  expect(readers).toEqual([]);
});
