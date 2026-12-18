import { describe, expect, it } from "vitest";
import type { Manifest, Variant } from "../../protocol/index.ts";
import {
  chooseVariant,
  detectUnmet,
  firstPlacement,
  knownUnmet,
  UNKNOWN_REQUIREMENT,
} from "./placement.ts";
import { REQUIREMENT_ROWS, type RequirementRows } from "./requirements.ts";

const variant = (extra: Partial<Variant> = {}): Variant => ({
  runtime: "js",
  entry: "w.js",
  files: [],
  policy: "plain",
  ...extra,
});

/** One worker with these variants. */
const pkg = (...variants: Variant[]): Manifest =>
  ({ workers: [{ id: "w", serves: ["outputs", "lsp"], variants }] }) as unknown as Manifest;

const none = () => [];
const holds = () => undefined;
const lacksThreads = (need: string) => (need === "threads" ? "no threads here" : undefined);

describe("the variant chosen by requirement and probe (D8, D160)", () => {
  it("rules out only the variant that names a requirement this host does not know", () => {
    const unmet = knownUnmet({ foreign: false }, { threads: { known: () => undefined } });
    for (const word of ["gpu", "toString", "__proto__", "constructor"])
      expect(unmet(word), word).toBe(UNKNOWN_REQUIREMENT);
    const m = pkg(variant({ requires: ["gpu"] }), variant({ requires: ["threads"] }));
    expect(chooseVariant(m, 0, none, unmet)).toEqual({
      index: 1,
      skipped: [
        { index: 0, kind: "unmet", requires: ["gpu"], reason: `gpu: ${UNKNOWN_REQUIREMENT}` },
      ],
    });
  });

  it("tries the last variant whose requirements hold when no probes pass, and none when none hold", () => {
    const m = pkg(variant({ probes: ["gc"] }), variant({ probes: ["gc"], requires: ["threads"] }));
    expect(chooseVariant(m, 0, (p) => p, lacksThreads)).toEqual({ index: 0, skipped: [] });
    const threaded = pkg(variant({ requires: ["threads"] }));
    expect(chooseVariant(threaded, 0, none, lacksThreads)).toMatchObject({
      index: undefined,
      skipped: [{ index: 0, kind: "unmet" }],
    });
  });

  it("names a probe that failed for a variant passed over", () => {
    const m = pkg(variant({ probes: ["gc"] }), variant());
    expect(chooseVariant(m, 0, (p) => p, holds).skipped).toEqual([
      { index: 0, kind: "missing", probes: ["gc"] },
    ]);
  });

  it("counts a detection that throws as unmet, with its error", async () => {
    const failing: RequirementRows = {
      threads: { known: () => undefined, detect: () => Promise.reject(new Error("boom")) },
    };
    const m = pkg(variant({ requires: ["threads"] }), variant());
    expect((await detectUnmet(m, { foreign: false }, failing))("threads")).toMatch(/failed: boom/);
  });

  it("sends a package no variant of which runs here to the remote, for the workers it takes", () => {
    const m = pkg(variant({ requires: ["threads"] }));
    const unmet = knownUnmet({ foreign: false }, REQUIREMENT_ROWS);
    expect(firstPlacement(m, { prefer: "local" }, none, unmet)).toMatchObject({
      away: [true],
      variant: 0,
      fallbackInfo: { kind: "unmet", requires: ["threads"] },
    });
    expect(firstPlacement(m, undefined, none, unmet).away).toEqual([false]);
    expect(firstPlacement(m, { prefer: "local", roles: ["outputs"] }, none, unmet).away).toEqual([
      false,
    ]);
  });
});
