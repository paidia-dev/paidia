import { describe, expect, it } from "vitest";
import { PROBES } from "../protocol/index.ts";
import { missingProbes } from "./probes.ts";

describe("probes", () => {
  it("covers every probe of the manifest", () => {
    expect(missingProbes(PROBES.filter((p) => p !== "jspi"))).toEqual([]);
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
