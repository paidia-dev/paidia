// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { type Manifest, manifestSchema, REQUIREMENTS, readManifest } from "./manifest.ts";
import { isClosed } from "./readable.ts";
import { formatIssues, MAX_ISSUES, type Schema, validate } from "./schema.ts";

type Any = Schema<unknown>;
type Path = readonly (string | number)[];
// biome-ignore lint/suspicious/noExplicitAny: these tests put into a manifest what its type does not allow.
type Loose = any;

const hash = "a".repeat(64);
const file = { path: "w.js", hash, bytes: 1, compressed: 1 };
const plain = { runtime: "js", entry: "w.js", files: [file], policy: "plain" };
const ANSI = "text/x-ansi";

/** With no part twice in it, so that a change is one change. */
const copy = (value: object): Loose => JSON.parse(JSON.stringify(value));

/** A package that uses every closed list of a manifest, each in the first of two of its kind. */
const full = (): Loose =>
  copy({
    manifest: 1,
    id: "toy",
    name: "Toy",
    version: "1",
    aliases: [],
    extensions: [".toy"],
    grammar: { scopeName: "source.toy", path: "g.json" },
    workers: [
      {
        id: "both",
        serves: ["outputs", "lsp"],
        variants: [
          {
            runtime: "wasm",
            entry: "w.js",
            files: [file, { ...file, path: "w.wasm", encoding: "gzip", decoded: 2, lazy: true }],
            probes: ["gc"],
            requires: ["threads"],
            policy: "wasm",
            features: ["steps"],
          },
          plain,
        ],
      },
      { id: "runs", serves: ["outputs"], variants: [plain] },
    ],
    outputs: [
      {
        id: "run",
        title: "Run",
        triggers: ["run", "demand"],
        needs: "position",
        follow: "cursor",
        kinds: ["text/plain", ANSI, "audio/wav"],
        takes: ["stdin", "argv"],
        params: [
          { id: "depth", title: "Depth", type: "integer", default: 1 },
          { id: "seed", title: "Seed", type: "integer", default: 1 },
        ],
        session: true,
        parts: [
          { id: "out", title: "Out", kinds: [ANSI], stream: "stdout" },
          { id: "err", title: "Err", kinds: [ANSI], stream: "stderr" },
          { id: "rest", title: "Rest", kinds: ["text/plain", "audio/wav"] },
          { id: "wave", title: "Wave", kinds: ["audio/wav"], view: "wave" },
        ],
      },
      { id: "tree", title: "Tree", triggers: ["change"], kinds: ["text/plain"] },
      {
        id: "check",
        title: "Check",
        triggers: ["run"],
        kinds: ["application/vnd.playground.verdicts+json"],
        tests: true,
      },
    ],
    groups: [{ id: "all-of-it", title: "All", shows: ["run", "run.wave", "tree"] }],
    examples: [
      { name: "One", path: "1.toy", status: "error" },
      { name: "Two", path: "2.toy" },
    ],
    readsFiles: true,
    renderers: [
      { kind: "application/vnd.toy.plot+json", module: "plot.js" },
      { kind: "application/vnd.toy.film+json", module: "film.js", policy: "wasm" },
    ],
    license: "MIT",
  });

/** Every closed list that `schema` holds for `value`, by its place. */
function lists(schema: Any, value: Loose, path: Path = []): Path[] {
  if (isClosed(schema)) return [path];
  const [inner] = schema.args as [Loose];
  if (schema.kind === "array")
    return (value as Loose[]).flatMap((item, i) => lists(inner, item, [...path, i]));
  if (schema.kind !== "object") return [];
  return Object.entries(inner as Record<string, Any>).flatMap(([key, held]) =>
    value[key] === undefined ? [] : lists(held, value[key], [...path, key]),
  );
}

/** Whether a closed list stands anywhere in `schema`. */
function holdsClosed(schema: Any): boolean {
  if (isClosed(schema)) return true;
  const [inner] = schema.args as [Loose];
  if (schema.kind === "object") return Object.values(inner as object).some(holdsClosed);
  if (schema.kind === "union" || schema.kind === "tuple") return inner.some(holdsClosed);
  return (schema.kind === "array" || schema.kind === "record") && holdsClosed(inner);
}

/** The places of the closed lists in `schema` alone: a list's items are `*`. */
function places(schema: Any, path = ""): string[] {
  if (isClosed(schema)) return [path];
  const [inner] = schema.args as [Loose];
  if (schema.kind === "array") return places(inner, `${path}.*`);
  if (schema.kind === "object")
    return Object.entries(inner as Record<string, Any>).flatMap(([k, s]) =>
      places(s, `${path}.${k}`),
    );
  return holdsClosed(schema) ? [`${path} (${schema.kind})`] : [];
}

const put = (value: Loose, path: Path, word: unknown): void => {
  const at = path.slice(0, -1).reduce((v, key) => v[key], value);
  at[path[path.length - 1] as string | number] = word;
};

const read = (value: unknown): Manifest => {
  const result = readManifest(value);
  if (!result.ok) throw new Error(formatIssues(result.issues));
  return result.value;
};
const issue = (value: unknown): string => {
  const result = readManifest(value);
  return result.ok ? "read" : formatIssues(result.issues);
};

describe("a manifest of a later version (D209)", () => {
  const found = lists(manifestSchema as Any, full());

  it("is read as it is when this version knows every word", () => {
    const m = full();
    expect(validate(manifestSchema, m)).toEqual({ ok: true, value: m });
    expect(read(m).outputs).toEqual(m.outputs);
  });

  it("is refused for a hundred faults, and no rule reads what was not checked (D209)", () => {
    const m = full();
    const variants = m.workers[0].variants;
    variants[0].files = Array(MAX_ISSUES).fill(7);
    variants.push({ ...variants[0], files: [null] });
    const result = readManifest(m);
    expect(result.ok ? 0 : result.issues.length).toBe(MAX_ISSUES);
  });

  it("has every closed list of the schema tried below", () => {
    const tried = found.map((path) =>
      ["", ...path.map((key) => (typeof key === "number" ? "*" : key))].join("."),
    );
    expect([...new Set(tried)].sort()).toEqual([...new Set(places(manifestSchema as Any))].sort());
  });

  it.each(
    found.filter((path) => path[0] !== "manifest").map((path) => [path.join("."), path] as const),
  )(
    "loses to an invented word at %s only what depends on it, and its author hears of it",
    (at, path) => {
      const m = full();
      put(m, path, "invented");
      expect(validate(manifestSchema, m).ok).toBe(false);
      const got = read(m) as Loose;
      const want = full();
      const [list, index] = path as [string, number];
      // Everything beside the one entry is there, as it was written.
      for (const key of ["workers", "outputs", "examples"]) {
        const rest = want[key].filter((_: unknown, i: number) => key !== list || i !== index);
        expect(got[key], at).toEqual(expect.arrayContaining(rest));
      }
      expect(JSON.stringify(got), at).not.toContain('"policy":"invented"');
      if (list === "workers") {
        const worker = got.workers.find((w: Loose) => w.id === want.workers[index].id);
        if (path[2] === "variants")
          expect(worker.variants).toHaveLength(want.workers[index].variants.length);
      }
    },
  );

  it("keeps the place of a variant it cannot read, which requires what it does not know", () => {
    for (const [key, value, requires] of [
      ["policy", "wasm-gpu", 'policy "wasm-gpu"'],
      ["runtime", "wasi", 'runtime "wasi"'],
      ["probes", ["gc", "wide-arithmetic"], 'probes "wide-arithmetic"'],
      ["requires", ["threads", "gpu"], "gpu"],
    ] as const) {
      const m = full();
      m.workers[0].variants[0][key] = value;
      const [unread, second] = read(m).workers[0]?.variants ?? [];
      expect(unread, key).toEqual({
        runtime: "js",
        entry: "unread",
        files: [],
        policy: "plain",
        requires: [requires],
        features: ["steps"],
      });
      expect(second).toEqual(plain);
    }
    const m = full();
    for (const f of m.workers[0].variants[0].files) Object.assign(f, { encoding: "zstd" });
    expect(read(m).workers[0]?.variants[0]?.requires).toEqual(['files.encoding "zstd"']);
  });

  // A later version may call a probe or a policy as this one calls a requirement.
  it.each(
    found
      .filter((path) => path[0] === "workers" && path[2] === "variants")
      .flatMap((path) => REQUIREMENTS.map((word) => [path.join("."), word, path] as const)),
  )(
    "requires of a variant it cannot read at %s, for the word %s, nothing a host meets",
    (at, word, path) => {
      const m = full();
      put(m, path, word);
      if (validate(manifestSchema, m).ok) return;
      const [worker, , index] = path.slice(1) as [number, string, number];
      const requires = read(m).workers[worker]?.variants[index]?.requires ?? [];
      expect(requires, at).not.toEqual([]);
      for (const known of REQUIREMENTS) expect(requires, at).not.toContain(known);
    },
  );

  it("does not hold to the schema what it leaves out", () => {
    const m = full();
    const [first] = m.workers[0].variants;
    first.runtime = "component";
    delete first.entry;
    first.files[1].encoding = "zstd";
    first.files[1].bytes = "2";
    m.examples[0] = { name: 1, path: "1.toy", status: "skipped" };
    const got = read(m);
    expect(got.workers[0]?.variants.map((v) => v.entry)).toEqual(["unread", "w.js"]);
    expect(got.workers[0]?.variants[0]?.requires).toEqual([
      'runtime "component"',
      'files.encoding "zstd"',
    ]);
    expect(got.examples).toEqual([{ name: "Two", path: "2.toy" }]);
    expect(issue({ manifest: 2, packages: "of another shape" })).toBe(
      '(root): needs a newer Paidia: this version does not know manifest "2"',
    );
  });

  it("does not hold an output, a part or a worker to it either, when no word of its list is left", () => {
    const m = full();
    Object.assign(m.outputs[0].parts[0], { kinds: ["audio/flac"], title: {} });
    m.outputs.push(
      { id: "saved", triggers: ["save"], timeoutMs: "none" },
      { id: "heard", triggers: ["run"], kinds: ["audio/flac"], title: {} },
    );
    m.workers.push({ id: "later", serves: ["debug"] });
    const got = read(m);
    expect(got.outputs.map((o) => o.id)).toEqual(["run", "tree", "check"]);
    expect(got.outputs[0]?.parts?.map((p) => p.id)).toEqual(["err", "rest", "wave"]);
    expect(got.workers.map((w) => w.id)).toEqual(["both", "runs"]);
    // With a word left, it is.
    m.outputs[3].triggers.push("run");
    expect(issue(m)).toContain("outputs[3].timeoutMs");
  });

  it("names the first unknown words of many, never all", () => {
    const m = full();
    const files = Array.from({ length: 4096 }, (_, i) => ({ ...file, encoding: `later${i}` }));
    m.workers[0].variants[0].files = files;
    expect(read(m).workers[0]?.variants[0]?.requires).toHaveLength(8);
    for (const w of m.workers) w.serves = Array.from({ length: 20 }, (_, i) => `later${i}`);
    expect(issue(m)).toMatch(/"later7" and \d+ more$/);
  });

  it("leaves a word out of a list, and what holds the list when nothing is left of it", () => {
    const m = full();
    m.outputs[0].kinds.push("audio/flac");
    m.outputs[0].takes = ["files"];
    m.outputs[0].parts[3].view = "spectrum";
    // A group of what is gone is gone too.
    m.groups.push({ id: "spectrum", title: "Spectrum", shows: ["run.wave"] });
    m.outputs[1].triggers = ["save"];
    m.workers[0].serves.push("debug");
    // A worker that serves only what this version does not know serves nothing here.
    m.workers.push({ id: "later", serves: ["debug"], variants: [plain] });
    const got = read(m);
    expect(got.outputs.map((o) => o.id)).toEqual(["run", "check"]);
    expect(got.outputs[0]).toMatchObject({ kinds: ["text/plain", ANSI, "audio/wav"], takes: [] });
    expect(got.groups?.map((g) => g.shows)).toEqual([["run"]]);
    expect(got.workers.map((w) => [w.id, w.serves])).toEqual([
      ["both", ["outputs", "lsp"]],
      ["runs", ["outputs"]],
    ]);
  });

  it.each(["all", "none", "shown"])(
    "leaves out an output, a part and a group called %s",
    (word) => {
      const m = full();
      m.outputs[0].parts[0].id = word;
      m.outputs[1].id = word;
      m.groups[0].id = word;
      const got = read(m);
      expect(got.outputs.map((o) => o.id)).toEqual(["run", "check"]);
      expect(got.outputs[0]?.parts?.map((p) => p.id)).toEqual(["err", "rest", "wave"]);
      expect(got.groups).toEqual([]);
    },
  );

  it("needs a newer Paidia when its version is later, or no worker serves its outputs", () => {
    expect(issue({ ...full(), manifest: 2 })).toBe(
      '(root): needs a newer Paidia: this version does not know manifest "2"',
    );
    const m = full();
    for (const w of m.workers) w.serves = ["notebook"];
    expect(issue(m)).toContain("needs a newer Paidia");
  });

  it("is refused for what is no word, as before", () => {
    const outputs = full().outputs;
    for (const [change, at] of [
      [{ manifest: 0 }, "manifest"],
      [{ manifest: "x y" }, "manifest"],
      [{ outputs: [{ ...outputs[0], triggers: ["two words"] }] }, "outputs[0].triggers[0]"],
      [{ outputs: [{ ...outputs[0], triggers: [] }] }, "triggers is empty"],
      [{ outputs: [{ ...outputs[0], kinds: [1] }] }, "outputs[0].kinds[0]"],
      [{ license: undefined }, "license: missing"],
    ] as const)
      expect(issue({ ...full(), ...change })).toContain(at);
  });
});
