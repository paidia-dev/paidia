// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import type { FileEntry, Manifest, Variant } from "./manifest.ts";
import {
  declaredFeatures,
  distinctBytes,
  lacksAt,
  roleBytes,
  rolesServed,
  workersFor,
} from "./roles.ts";

const hash = (n: number) => String(n).repeat(64).slice(0, 64);
const file = (path: string, n: number, compressed: number, extra: Partial<FileEntry> = {}) =>
  ({ path, hash: hash(n), bytes: compressed, compressed, ...extra }) as FileEntry;
const variant = (files: FileEntry[]) =>
  ({ runtime: "js", entry: files[0]?.path ?? "", files, policy: "wasm" }) as const;

/** An outputs worker and a language server that both list `shared` (a file of 1000 bytes). */
function split(): Pick<Manifest, "workers"> {
  const shared = file("shared.txt", 3, 1000);
  return {
    workers: [
      { id: "out", serves: ["outputs"], variants: [variant([file("out.js", 1, 10), shared])] },
      { id: "lsp", serves: ["lsp"], variants: [variant([file("lsp.js", 2, 20), shared])] },
    ],
  };
}

describe("roles", () => {
  it("names the workers a role needs, and the first worker for a role none serves", () => {
    const m = split();
    expect(workersFor(m, ["outputs"])).toEqual([0]);
    expect(workersFor(m, ["lsp"])).toEqual([1]);
    expect(workersFor(m, ["lsp", "outputs"])).toEqual([0, 1]);
    const outputsOnly = { workers: [m.workers[0] as Manifest["workers"][number]] };
    expect(workersFor(outputsOnly, ["lsp"])).toEqual([0]);
    expect(rolesServed(m)).toEqual(["outputs", "lsp"]);
    expect(rolesServed(outputsOnly)).toEqual(["outputs"]);
  });

  it("counts a file two workers list once", () => {
    const m = split();
    expect(roleBytes(m, 0, ["outputs"]).bytes).toBe(1010);
    expect(roleBytes(m, 0, ["lsp"]).bytes).toBe(1020);
    expect(roleBytes(m, 0, ["outputs", "lsp"]).bytes).toBe(1030);
    // A worker that runs elsewhere downloads nothing.
    expect(roleBytes(m, 0, ["outputs", "lsp"], (i) => i === 1).bytes).toBe(1010);
  });

  it("counts a file in parts by its parts, and a file marked lazy out of the first Run", () => {
    const parted = file("big.wasm", 4, 300, {
      parts: [
        { path: "big.wasm.part0", hash: hash(5), bytes: 200, compressed: 200 },
        { path: "big.wasm.part1", hash: hash(6), bytes: 100, compressed: 100 },
      ],
    });
    const lazy = file("pack.bin", 7, 50, { lazy: true });
    const a = variant([file("a.js", 1, 10), parted, lazy]);
    const b = variant([file("b.js", 2, 20), parted, { ...lazy, lazy: false }]);
    expect(distinctBytes([a])).toEqual({ bytes: 360, runBytes: 310 });
    // The lazy file is fetched at start as soon as one worker needs it then.
    expect(distinctBytes([a, b])).toEqual({ bytes: 380, runBytes: 380 });
  });
});

describe("what the workers declare (D160)", () => {
  it("gives a worker's features wherever it runs, each once (D160)", () => {
    const only = { variants: [], remote: { build: "a".repeat(64), features: ["steps", "input"] } };
    expect(declaredFeatures(only)).toEqual(["steps", "input"]);
    const both = {
      variants: [{ features: ["input"] } as Variant],
      remote: { build: "a".repeat(64), features: ["input", "inspect"] },
    };
    expect(declaredFeatures(both)).toEqual(["input", "inspect"]);
    expect(declaredFeatures({ variants: [] })).toEqual([]);
  });

  it("says what a variant lacks across the workers, the last variant standing for a shorter list (D160)", () => {
    const worker = (...lacks: (string[] | undefined)[]) => ({
      variants: lacks.map((l) => ({ ...(l ? { lacks: l } : {}) }) as Variant),
    });
    const m = {
      workers: [
        worker(undefined, ["one core"]),
        worker(undefined, ["one core", "no fs"]),
        worker(undefined),
      ],
    } as unknown as Pick<Manifest, "workers">;
    expect(lacksAt(m, 0)).toEqual([]);
    expect(lacksAt(m, 1)).toEqual(["one core", "no fs"]);
    expect(lacksAt(m, 5)).toEqual(["one core", "no fs"]);
  });
});
