import { describe, expect, it } from "vitest";
import type { FileEntry, Manifest } from "../../protocol/manifest.ts";
import { FEATURES, lackedFeatures } from "./table.ts";

const file = (path: string) =>
  ({ path, hash: "1".repeat(64), bytes: 10, compressed: 10 }) as FileEntry;
const variant = (files: FileEntry[]) =>
  ({ runtime: "js", entry: files[0]?.path ?? "", files, policy: "wasm" }) as const;

describe("lackedFeatures", () => {
  const worker = (...features: (string[] | undefined)[]): Pick<Manifest, "workers"> => ({
    workers: [
      {
        id: "w",
        serves: ["outputs"],
        variants: features.map((f) => ({
          ...variant([file("w.js")]),
          ...(f ? { features: f } : {}),
        })),
      },
    ],
  });

  it("is what the first variant declares and the one this browser runs lacks (D94)", () => {
    const m = worker(["input", "fileProgress"], ["fileProgress"], []);
    expect(lackedFeatures(m, 0)).toEqual([]);
    expect(lackedFeatures(m, 1)).toEqual(["input"]);
    // A worker with fewer variants runs its last.
    expect(lackedFeatures(m, 5)).toEqual(["input", "fileProgress"]);
    // Nothing declared, or the same: nothing lacking.
    expect(lackedFeatures(worker(undefined, ["input"]), 1)).toEqual([]);
    expect(lackedFeatures(worker(["input"], ["input"]), 1)).toEqual([]);
  });
});

describe("the degradations row", () => {
  it("loads the feature only where the variant lacks one, not for any fallback (D94)", () => {
    const when = FEATURES.find((row) => row.name === "degradations")?.when.placement;
    const options = Object.freeze({ language: "toy" });
    expect(when?.({ remote: false, variant: 1, lacks: [] }, options)).toBe(false);
    expect(when?.({ remote: false, variant: 1, lacks: ["input"] }, options)).toBe(true);
  });
});
