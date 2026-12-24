// SPDX-License-Identifier: MIT OR Apache-2.0
// Negotiation and the first additions (docs/plan.md D84).
import { describe, expect, it } from "vitest";
import { HOST_FEATURES, isLocaleTag, RUN_INPUT_LIMITS, WORKER_FEATURES } from "./features.ts";
import { METHOD } from "./methods.ts";
import { toyManifest } from "./fixtures.ts";
import { manifestSchema } from "./manifest.ts";
import {
  checkRunInputs,
  clientCapability,
  hostKinds,
  hostNegotiation,
  initializeParams,
  optionValues,
  outputDecl,
  produceParams,
  serverCapability,
  workerFeatures,
} from "./outputs.ts";
import { formatIssues, is, validate } from "./schema.ts";

// biome-ignore lint/suspicious/noExplicitAny: these tests build shapes no type allows, on purpose.
type Loose = any;

describe("the feature names (D150, D95)", () => {
  it("hold every feature a row of the table needs, each side's apart", () => {
    const named = (side: "host" | "worker") =>
      [
        ...new Set(
          Object.values(METHOD).flatMap((row) =>
            "feature" in row && row.feature.side === side ? [row.feature.name] : [],
          ),
        ),
      ].sort();
    expect(HOST_FEATURES).toEqual(expect.arrayContaining(named("host")));
    expect(WORKER_FEATURES).toEqual(expect.arrayContaining(named("worker")));
  });
});

const why = (schema: Parameters<typeof validate>[0], value: unknown): string => {
  const r = validate(schema, value);
  return r.ok ? "ok" : formatIssues(r.issues);
};

const run: Loose = {
  id: "run",
  title: "Output",
  triggers: ["run"],
  kinds: ["text/plain"],
  takes: ["stdin", "argv"],
  options: [
    {
      id: "mode",
      title: "Mode",
      values: [
        { id: "fast", title: "Fast" },
        { id: "slow", title: "Slow" },
      ],
      default: "slow",
    },
  ],
};

describe("features lists", () => {
  const out = { version: 1, outputs: [] };

  it("are optional on both sides, and absent means none", () => {
    expect(is(clientCapability, { version: 1, kinds: [] })).toBe(true);
    expect(is(serverCapability, out)).toBe(true);
    expect(workerFeatures({ capabilities: { experimental: { playground: out } } })).toEqual([]);
    expect(hostNegotiation({ capabilities: {} })).toEqual({ features: [] });
  });

  it("take names, and refuse a name twice, a bad name, or a list that is not one", () => {
    expect(is(clientCapability, { version: 1, kinds: [], features: ["input", "other"] })).toBe(
      true,
    );
    expect(why(serverCapability, { ...out, features: ["steps", "steps"] })).toMatch(/twice/);
    expect(is(serverCapability, { ...out, features: ["not a name"] })).toBe(false);
    expect(is(serverCapability, { ...out, features: "steps" })).toBe(false);
    expect(is(serverCapability, { ...out, features: Array(65).fill("a") })).toBe(false);
  });

  it("the kinds the host renders are read from initialize, each one this version can read", () => {
    const params = (kinds: unknown) => ({
      capabilities: { experimental: { playground: { version: 1, kinds, features: [] } } },
    });
    // A package's own kind among them.
    const goals = "application/vnd.playground.goals+json";
    const listed = ["text/plain", goals, "application/vnd.acme.plot+json"];
    expect(hostKinds(params(listed))).toEqual(listed);
    // A later version's kinds, or a name that is none, are left out; the rest are kept.
    expect(hostKinds(params(["text/plain", "text/markdown", goals, "image/avif", 3]))).toEqual([
      "text/plain",
      goals,
    ]);
    expect(hostKinds(params("text/plain"))).toEqual([]);
    expect(hostKinds(null)).toEqual([]);
  });

  it("are read from initialize, and a list that is not valid counts as none", () => {
    const params = (features: unknown, locale?: unknown) => ({
      locale,
      capabilities: { experimental: { playground: { version: 1, kinds: [], features } } },
    });
    expect(hostNegotiation(params(["input"], "de"))).toEqual({ features: ["input"], locale: "de" });
    expect(hostNegotiation(params(["input", "input"]))).toEqual({ features: [] });
    expect(hostNegotiation(params("input"))).toEqual({ features: [] });
    expect(hostNegotiation(params([], "not a locale!"))).toEqual({ features: [] });
    expect(hostNegotiation(null)).toEqual({ features: [] });
    const result = (features: unknown) => ({
      capabilities: { experimental: { playground: { ...out, features } } },
    });
    expect(workerFeatures(result(["steps", "inspect"]))).toEqual(["steps", "inspect"]);
    expect(workerFeatures(result(["x y"]))).toEqual([]);
  });

  it("initialize's locale is an IETF tag", () => {
    for (const ok of ["en", "pt-BR", "zh-Hant-TW", "ar"]) expect(isLocaleTag(ok)).toBe(true);
    for (const bad of ["", "e", "english-language-name", "en_US", "en US", 3, null])
      expect(isLocaleTag(bad)).toBe(false);
    expect(is(initializeParams, { locale: "de", processId: null })).toBe(true);
    expect(is(initializeParams, { locale: "de!" })).toBe(false);
  });
});

describe("output declarations", () => {
  it("accept takes, options and follow", () => {
    expect(why(outputDecl, run)).toBe("ok");
    expect(
      why(outputDecl, {
        id: "goals",
        title: "Goals",
        triggers: ["demand"],
        needs: "position",
        follow: "cursor",
        kinds: ["text/plain"],
      }),
    ).toBe("ok");
  });

  it("refuse what cannot work", () => {
    const bad = (extra: object) => why(outputDecl, { ...run, ...extra });
    expect(bad({ takes: ["stdout"] })).not.toBe("ok");
    expect(bad({ takes: ["stdin", "stdin"] })).toMatch(/twice/);
    expect(bad({ follow: "cursor" })).toMatch(/needs/);
    expect(bad({ follow: "scroll", triggers: ["demand"], needs: "position" })).not.toBe("ok");
    const option = run.options[0];
    expect(bad({ options: [{ ...option, values: [option.values[0]] }] })).toMatch(/two values/);
    expect(bad({ options: [{ ...option, default: "gone" }] })).toMatch(/default gone/);
    expect(bad({ options: [{ ...option, values: [option.values[0], option.values[0]] }] })).toMatch(
      /share an id/,
    );
    expect(bad({ options: [option, option] })).toMatch(/two options/);
    expect(bad({ options: [{ ...option, id: "Mode" }] })).not.toBe("ok");
  });
});

describe("a run's inputs", () => {
  const base = { output: "run", textDocument: { uri: "playground:///a" }, trigger: "run" };
  const decl: Loose = run;

  it("are stdin, argv and options, within limits", () => {
    expect(
      why(produceParams, { ...base, stdin: "x\n", argv: ["-n", "3"], options: { mode: "fast" } }),
    ).toBe("ok");
    expect(why(produceParams, { ...base, stdin: "é".repeat(600_000) })).toMatch(/bytes/);
    expect(is(produceParams, { ...base, stdin: "a".repeat(RUN_INPUT_LIMITS.stdinBytes) })).toBe(
      true,
    );
    expect(is(produceParams, { ...base, stdin: "a".repeat(RUN_INPUT_LIMITS.stdinBytes + 1) })).toBe(
      false,
    );
    expect(is(produceParams, { ...base, argv: Array(65).fill("a") })).toBe(false);
    expect(why(produceParams, { ...base, argv: ["é".repeat(3000)] })).toMatch(/bytes/);
    expect(is(produceParams, { ...base, argv: "-n 3" })).toBe(false);
    expect(is(produceParams, { ...base, options: { mode: 3 } })).toBe(false);
    expect(
      is(produceParams, {
        ...base,
        options: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`o${i}`, "a"])),
      }),
    ).toBe(false);
  });

  it("are checked against what the output declares", () => {
    expect(
      checkRunInputs(decl, { stdin: "x", argv: [], options: { mode: "fast" } }),
    ).toBeUndefined();
    expect(checkRunInputs(decl, {})).toBeUndefined();
    expect(checkRunInputs({ ...decl, takes: ["argv"] }, { stdin: "x" })).toMatch(
      /does not take stdin/,
    );
    expect(checkRunInputs({ ...decl, takes: undefined }, { argv: [] })).toMatch(
      /does not take argv/,
    );
    expect(checkRunInputs(decl, { options: { other: "a" } })).toMatch(/no option other/);
    expect(checkRunInputs(decl, { options: { mode: "medium" } })).toMatch(/no value medium/);
    expect(checkRunInputs({ ...decl, options: undefined }, { options: {} })).toBeUndefined();
    expect(checkRunInputs(decl, { options: "fast" })).toMatch(/not an object/);
    // A value that JSON carries and no text shows.
    expect(checkRunInputs(decl, { options: { mode: { toString: 1 } } })).toMatch(
      /option mode of \w+ is not a string/,
    );
  });

  it("have each option's value, its default, or its first", () => {
    expect(optionValues(decl)).toEqual({ mode: "slow" });
    expect(optionValues(decl, { mode: "fast" })).toEqual({ mode: "fast" });
    const first = { ...decl, options: [{ ...(decl.options?.[0] as object), default: undefined }] };
    expect(optionValues(first)).toEqual({ mode: "fast" });
    expect(optionValues({ ...decl, options: undefined })).toEqual({});
  });
});

describe("manifest additions", () => {
  const manifest = (extra: object) => ({ ...toyManifest(), ...extra });

  it("accept project, l10n and a variant's features", () => {
    const m = manifest({
      project: {
        main: "src/main.rs",
        files: [{ path: "Cargo.toml", source: "project/Cargo.toml", hash: "a".repeat(64) }],
      },
      l10n: {
        de: { path: "l10n/de.json" },
        "pt-BR": { path: "l10n/pt-BR.json", hash: "b".repeat(64) },
      },
    }) as Loose;
    m.workers[0].variants[0].features = ["input"];
    expect(why(manifestSchema, m)).toBe("ok");
  });

  it("refuse a project or catalogue that cannot work", () => {
    const f = (path: string) => ({ path, source: "p/x" });
    expect(why(manifestSchema, manifest({ project: { files: [f("a"), f("a")] } }))).toMatch(
      /share a path/,
    );
    expect(why(manifestSchema, manifest({ project: { main: "a", files: [f("a")] } }))).toMatch(
      /main/,
    );
    expect(
      why(manifestSchema, manifest({ project: { files: [{ path: "../x", source: "p" }] } })),
    ).not.toBe("ok");
    expect(why(manifestSchema, manifest({ l10n: { "de DE": { path: "l10n/de.json" } } }))).toMatch(
      /language tag/,
    );
    expect(why(manifestSchema, manifest({ l10n: { de: { path: "/etc/passwd" } } }))).not.toBe("ok");
    const m = manifest({}) as Loose;
    m.workers[0].variants[0].features = ["input", "input"];
    expect(why(manifestSchema, m)).toMatch(/twice/);
  });
});
