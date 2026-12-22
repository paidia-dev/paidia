import { describe, expect, it, vi } from "vitest";
import type { VariantOption } from "../../data/variant.ts";
import type { Manifest, Variant } from "../../protocol/index.ts";
import { detectUnmet, runsIsolated } from "./judge.ts";
import {
  chooseVariant,
  downloadOf,
  firstPlacement,
  knownUnmet,
  type Unmet,
  UNKNOWN_REQUIREMENT,
} from "./placement.ts";
import { allowedBy, REQUIREMENT_ROWS, type RequirementRows } from "./requirements.ts";

const variant = (extra: Partial<Variant> = {}): Variant => ({
  runtime: "js",
  entry: "w.js",
  files: [],
  policy: "plain",
  ...extra,
});

/** One worker with these variants. */
const pkg = (...variants: Variant[]): Manifest =>
  ({
    id: "toy",
    workers: [{ id: "w", serves: ["outputs", "lsp"], variants }],
  }) as unknown as Manifest;

const none = () => [];
const holds: Unmet = { requirement: () => undefined };
const lacksThreads: Unmet = {
  requirement: (need) => (need === "threads" ? "no threads here" : undefined),
};

describe("the variant chosen by requirement and probe (D8, D160)", () => {
  it("rules out only the variant that names a requirement this host does not know", () => {
    const unmet = knownUnmet({ foreign: false }, { threads: { known: () => undefined } });
    for (const word of ["gpu", "toString", "__proto__", "constructor"])
      expect(unmet.requirement(word), word).toBe(UNKNOWN_REQUIREMENT);
    const m = pkg(variant({ requires: ["gpu"] }), variant({ requires: ["threads"] }));
    expect(chooseVariant(m, 0, none, unmet)).toEqual({
      index: 1,
      skipped: [
        { index: 0, kind: "unmet", requires: ["gpu"], reason: `gpu: ${UNKNOWN_REQUIREMENT}` },
      ],
    });
  });

  it("reads a variant's own requirements, not what `Object.prototype` holds", () => {
    const plain = variant();
    const proto = Object.prototype as { requires?: string[] };
    proto.requires = ["threads"];
    try {
      expect(chooseVariant(pkg(plain), 0, none, lacksThreads)).toEqual({ index: 0, skipped: [] });
      expect(runsIsolated([plain])).toBe(false);
    } finally {
      delete proto.requires;
    }
    expect(runsIsolated([variant({ requires: ["threads"] })])).toBe(true);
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
    const unmet = await detectUnmet(m, { foreign: false }, failing);
    expect(unmet.requirement("threads")).toMatch(/failed: boom/);
  });

  describe("the variants a site lets run", () => {
    const m = pkg(variant({ requires: ["threads"] }), variant(), variant());
    const said = "the option";
    const option = (variants: VariantOption, unmet = holds) =>
      chooseVariant(m, 0, none, { ...unmet, variants: allowedBy(m, variants, said) });
    const excluded = (index: number) => ({ index, kind: "excluded" });

    it("leaves out the others, and says so of each better one", () => {
      expect(option("auto")).toEqual({ index: 0, skipped: [] });
      expect(option("single")).toEqual({ index: 1, skipped: [excluded(0)] });
      expect(option("threads")).toEqual({ index: 0, skipped: [] });
      expect(option([2])).toEqual({ index: 2, skipped: [excluded(0), excluded(1)] });
    });

    it("warns once of an index the package lacks and of an option that leaves nothing", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        for (const _ of [1, 2]) {
          expect(option([7]).index).toBeUndefined();
          expect(option([1, 7]).index).toBe(1);
          expect(allowedBy(pkg(variant()), "threads", said)?.indices).toEqual([]);
          // One that runs only on the site's remote has none to leave out.
          expect(allowedBy(pkg(), "threads", said)).toBeUndefined();
        }
        expect(warn.mock.calls.map(([text]) => text)).toEqual([
          "paidia: toy: the option names no variant (7) and leaves none that may run: the package has 3, from 0",
          "paidia: toy: the option names no variant (7): the package has 3, from 0",
          "paidia: toy: the option leaves none that may run: the package has 1, from 0",
        ]);
      } finally {
        warn.mockRestore();
      }
    });

    it("never makes one run whose requirement is unmet, nor another in its place", () => {
      const unmet = { index: 0, kind: "unmet", requires: ["threads"] };
      expect(option("threads", lacksThreads)).toMatchObject({
        index: undefined,
        skipped: [unmet, excluded(1), excluded(2)],
      });
      expect(option([0, 2], lacksThreads)).toMatchObject({
        index: 2,
        skipped: [unmet, excluded(1)],
      });
    });

    it("detects nothing for a variant that is left out", async () => {
      const detect = vi.fn(async () => undefined);
      const rows: RequirementRows = { threads: { known: () => undefined, detect } };
      const facts = (variants: VariantOption) => ({
        foreign: false,
        variants: allowedBy(m, variants, said),
      });
      await detectUnmet(m, facts("single"), rows);
      expect(detect).not.toHaveBeenCalled();
      const judged = await detectUnmet(m, facts([0, 1]), rows);
      expect([detect.mock.calls.length, judged.variants?.indices]).toEqual([1, [0, 1]]);
    });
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
    // Nothing runs here, so Run says no download.
    const files = [{ path: "w.js", hash: "0", bytes: 5, compressed: 3 }];
    const heavy = pkg(variant({ requires: ["threads"], files }));
    expect(downloadOf(heavy, 0, [false], ["outputs"]).bytes).toBe(3);
    expect(downloadOf(heavy, undefined, [false], ["outputs"]).bytes).toBe(0);
    expect(firstPlacement(m, { prefer: "local", roles: ["outputs"] }, none, unmet).away).toEqual([
      false,
    ]);
  });
});
