// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { abbreviationsFile } from "./abbreviations.ts";
import { toyManifest } from "./fixtures.ts";
import {
  downloadSize,
  MAX_LACKS,
  MAX_LICENSE_LENGTH,
  MAX_REQUIRES,
  manifestSchema,
  readManifest,
} from "./manifest.ts";
import { formatIssues, validate } from "./schema.ts";
import { unknownKeys } from "./unknown-keys.ts";

// biome-ignore lint/suspicious/noExplicitAny: these tests break manifests on purpose, into shapes no type allows.
type Loose = any;

const check = (m: unknown): string => {
  const r = validate(manifestSchema, m);
  return r.ok ? "ok" : formatIssues(r.issues);
};

describe("manifest", () => {
  it("accepts the toy's, extra keys, extra word characters, a renamed package and a license of NOASSERTION", () => {
    expect(check(toyManifest())).toBe("ok");
    // Newer packages load: unknown keys are ignored.
    expect(check({ ...toyManifest(), future: { anything: 1 } })).toBe("ok");
    expect(check({ ...toyManifest(), editor: { wordChars: "-'?" } })).toBe("ok");
    expect(check({ ...toyManifest(), editor: { lineNumbers: false, wrap: true } })).toBe("ok");
    const abbreviations = { path: "symbols.json", leader: "`" };
    expect(check({ ...toyManifest(), editor: { abbreviations } })).toBe("ok");
    const typed = { quotes: ['"', "'"], indentAfter: [":", "of object"] };
    expect(check({ ...toyManifest(), editor: typed })).toBe("ok");
    const { aliases: _, ...unnamed } = toyManifest();
    expect(check(unnamed)).toBe("ok");
    expect(check({ ...toyManifest(), id: "toy-two", languageId: "toy" })).toBe("ok");
    expect(check({ ...toyManifest(), license: "NOASSERTION" })).toBe("ok");
    expect(check({ ...toyManifest(), extensions: [".toy_en"] })).toBe("ok");
  });

  it("takes a table of symbols whose names can be typed, and one place for the cursor in each (D260)", () => {
    const read = (table: unknown) => {
      const r = validate(abbreviationsFile, table);
      return r.ok ? "ok" : formatIssues(r.issues);
    };
    expect(read({ to: "→", "<>": "⟨$0⟩", _: "⦅$0", "\\": "\\", " ": "‿" })).toBe("ok");
    for (const name of ["", "a b", "a ", "  ", "\t", "\n"])
      expect(read({ [name]: "→" })).toContain(`${JSON.stringify(name)} is no name`);
    expect(read({ p: "$0($0)" })).toMatch(/"p" has `\$0` twice/);
    expect(read({ r: { symbol: "↑", title: "Take, Prefixes" } })).toBe("ok");
    expect(read({ r: { symbol: "↑", title: "a\nb" } })).toMatch(/^r\.title/);
    // Text that would show other code than there is (D242), and what is no line.
    for (const symbol of ["", "\n", "\u202e", "x".repeat(65), 1])
      expect(read({ s: symbol })).not.toBe("ok");
    for (const leader of ["", "a", " ", "ab"])
      expect(
        check({ ...toyManifest(), editor: { abbreviations: { path: "s.json", leader } } }),
      ).toMatch(/leader/);
  });

  it("has its unknown keys told, each with the known one it was likely meant to be (D190)", () => {
    const m = { $schema: "https://paidia.example/manifest.json", ...toyManifest() } as Loose;
    expect(unknownKeys(manifestSchema, m)).toEqual([]);
    m.workers[0].variants[0].require = ["simd"];
    m.outputs[0].Title = "x";
    m.examples[0].nmae = "x";
    m.future = {};
    m.l10n = { de: { path: "l10n/de.json", hsah: "x" } };
    expect(formatIssues(unknownKeys(manifestSchema, m)).split("\n")).toEqual([
      'workers[0].variants[0].require: no such key: is it "requires"?',
      "outputs[0].Title: no such key",
      "examples[0].nmae: no such key",
      "future: no such key",
      'l10n.de.hsah: no such key: is it "hash"?',
    ]);
  });

  it("takes a license of up to MAX_LICENSE_LENGTH characters (D163)", () => {
    const license = (n: number) => `MIT AND ${"A".repeat(n - 8)}`;
    expect(check({ ...toyManifest(), license: license(MAX_LICENSE_LENGTH) })).toBe("ok");
    expect(check({ ...toyManifest(), license: license(MAX_LICENSE_LENGTH + 1) })).toBe(
      `license: longer than ${MAX_LICENSE_LENGTH}`,
    );
  });

  it("accepts what version 1 gained in D67", () => {
    const m = toyManifest() as Loose;
    m.languageId = "toy";
    m.document = { terminator: ";;" };
    m.retired = ["old"];
    m.outputs[0].replaces = ["normal", "nf"];
    m.workers[0].variants[0].policy = "plain";
    m.workers[0].variants[0].files[1].lazy = true;
    Object.assign(m.examples[0], {
      expected: { run: "examples/id.out", tree: "examples/id.tree" },
      setup: "examples/id.setup",
      prelude: "examples/id.prelude",
      tests: "examples/id.tests",
    });
    expect(check(m)).toBe("ok");
  });

  it("holds an output that answers a page's tests to a press and to verdicts, and not first (D193)", () => {
    const m = toyManifest() as Loose;
    const kinds = ["application/vnd.playground.verdicts+json"];
    const tests = { id: "check", title: "Tests", triggers: ["run"], kinds, tests: true };
    const outputs = m.outputs;
    const say = (...list: Loose[]) => check({ ...m, outputs: list });
    expect(say(...outputs, tests)).toBe("ok");
    expect(say(tests)).toBe("ok");
    expect(say(tests, ...outputs)).toContain("list another before it");
    expect(say(...outputs, { ...tests, triggers: ["demand"] })).toContain(
      "add run to its triggers",
    );
    expect(say(...outputs, { ...tests, kinds: ["text/plain"] })).toContain("do not list");
    expect(say(...outputs, { ...tests, tests: false })).toContain("tests");
    // A page draws a package that a later version may allow.
    expect(readManifest({ ...m, outputs: [tests, ...outputs] }).ok).toBe(true);
  });

  it("accepts an example's input, arguments and files (D177, D179)", () => {
    const m = toyManifest() as Loose;
    Object.assign(m.examples[0], {
      stdin: "examples/id.in",
      argv: ["-v", ""],
      files: [{ path: "lib/my file.x", source: "examples/id.x" }],
    });
    // One with files is of a package that reads them (D237).
    expect(check(m)).toMatch(/example identity has files beside its code: say `readsFiles: true`/);
    m.readsFiles = true;
    expect(check(m)).toBe("ok");
    // It is opened by its name (D263); two that are their code alone may share one.
    const plain = { name: m.examples[0].name, path: "examples/id.x" };
    expect(check({ ...m, examples: [plain, ...m.examples] })).toContain("two examples are named");
    expect(check({ ...m, examples: [plain, plain] })).toBe("ok");
  });

  it("accepts a worker's remote, with variants or without (D71)", () => {
    const m = toyManifest() as Loose;
    m.workers[0].remote = { build: "a".repeat(64), startMs: 120_000 };
    expect(check(m)).toBe("ok");
    m.workers[0].variants = [];
    expect(check(m)).toBe("ok");
  });

  it("accepts a variant's requirements and what it lacks, and a remote's features (D160)", () => {
    const m = toyManifest() as Loose;
    m.workers[0].variants[0].requires = ["threads"];
    m.workers[0].variants[0].lacks = Array.from({ length: MAX_LACKS }, (_, i) => `lack ${i}`);
    m.workers[0].remote = { build: "a".repeat(64), features: ["steps"] };
    expect(check(m)).toBe("ok");
  });

  it("keeps what a variant lacks to visible words of one line, a bidirectional run inside one (D160)", () => {
    const m = toyManifest() as Loose;
    m.workers[0].variants[0].lacks = ["بدون\u200cرشته", "no 👩\u200d💻", "one core"];
    expect(check(m)).toBe("ok");
  });

  type Case = [string, (v: Loose) => unknown, string];
  const lackWith = (c: string): Case => [
    `a lack with U+${c.codePointAt(0)?.toString(16).padStart(4, "0")}`,
    (v) => (v.lacks = [`one${c}core`]),
    "lacks",
  ];
  it.each<Case>([
    ["a requirement named twice", (v: Loose) => (v.requires = ["threads", "threads"]), "requires"],
    ["a requirement that is no word", (v: Loose) => (v.requires = ["two words"]), "requires"],
    [
      "too many requirements",
      (v: Loose) => (v.requires = Array.from({ length: MAX_REQUIRES + 1 }, (_, i) => `r${i}`)),
      "requires",
    ],
    ["more lacks than eight", (v: Loose) => (v.lacks = Array(MAX_LACKS + 1).fill("x")), "lacks"],
    ["a lack longer than a label", (v: Loose) => (v.lacks = ["x".repeat(65)]), "lacks"],
    ["an empty lack", (v: Loose) => (v.lacks = [""]), "lacks"],
    ...["\n", "\r", "\u0000", "\u0085", "\u2028", "\u2029", "\u202e", "\u2067"].map(lackWith),
    ["a lack of invisible characters only", (v: Loose) => (v.lacks = ["\u200b \u00a0"]), "lacks"],
    ["a lack of a filler only", (v: Loose) => (v.lacks = ["\u3164"]), "lacks"],
    ["a lack of the blank Braille pattern only", (v: Loose) => (v.lacks = ["\u2800 "]), "lacks"],
    ["a lack of a combining mark only", (v: Loose) => (v.lacks = ["\u0301"]), "lacks"],
    ["a lack with a tag character", (v: Loose) => (v.lacks = ["a\u{E0041}"]), "lacks"],
  ])("refuses a variant with %s (D160)", (_, change, expected) => {
    const m = toyManifest() as Loose;
    change(m.workers[0].variants[0]);
    expect(readManifest(m).ok).toBe(false);
    expect(check(m)).toContain(expected);
  });

  describe("a file in parts", () => {
    const h = (c: string) => c.repeat(64);
    const parted = (edit: (file: Loose) => void = () => {}) => {
      const m = toyManifest() as Loose;
      const file = m.workers[0].variants[0].files[1];
      Object.assign(file, {
        bytes: 100000,
        compressed: 30000,
        parts: [
          { path: "wasm/server.wasm.part0", hash: h("1"), bytes: 60000, compressed: 20000 },
          { path: "wasm/server.wasm.part1", hash: h("2"), bytes: 40000, compressed: 10000 },
        ],
      });
      edit(file);
      return m;
    };

    it("is accepted, and its download counts each byte once", () => {
      const m = parted();
      expect(check(m)).toBe("ok");
      expect(downloadSize(m.workers[0].variants[0])).toBe(30400);
    });

    it.each([
      ["parts whose bytes do not add up", (f: Loose) => (f.parts[1].bytes = 1), "do not add up"],
      [
        "parts whose compressed sizes do not add up",
        (f: Loose) => (f.parts[1].compressed = 1),
        "compressed",
      ],
      ["no parts", (f: Loose) => (f.parts = []), "parts is empty"],
      ["a part path used twice", (f: Loose) => (f.parts[1].path = f.parts[0].path), "share a path"],
      ["a part with the file's path", (f: Loose) => (f.parts[0].path = f.path), "own path"],
      ["a part path out of the package", (f: Loose) => (f.parts[0].path = "../x"), "path"],
      ["a part with a short hash", (f: Loose) => (f.parts[0].hash = "ab"), "hash"],
    ])("rejects %s", (_name, edit, expected) => {
      expect(check(parted(edit))).toContain(expected);
    });

    it("rejects a part path that another file uses", () => {
      const m = parted((f) => (f.parts[0].path = "wasm/server.js"));
      expect(check(m)).toContain("share a path");
    });

    it("rejects an entry stored in parts, and a lazy one (D189)", () => {
      const m = parted();
      m.workers[0].variants[0].entry = "wasm/server.wasm";
      expect(check(m)).toContain("must be whole");
      const { files, entry } = m.workers[0].variants[0];
      Object.assign(files[1], { parts: undefined, lazy: true });
      expect(entry).toBe(files[1].path);
      expect(check(m)).toContain("must be there at the start");
    });
  });

  describe("an encoded file", () => {
    const encoded = (edit: (file: Loose) => void = () => {}) => {
      const m = toyManifest() as Loose;
      const file = m.workers[0].variants[0].files[1];
      Object.assign(file, { encoding: "gzip", decoded: 100000, bytes: 30000, compressed: 30000 });
      edit(file);
      return m;
    };

    it("is accepted, and its download is its stored size", () => {
      const m = encoded();
      expect(check(m)).toBe("ok");
      expect(downloadSize(m.workers[0].variants[0])).toBe(30400);
    });

    it("is accepted in parts, each as large as it is stored", () => {
      const m = encoded((f) => {
        f.parts = [
          { path: "wasm/server.wasm.part0", hash: "1".repeat(64), bytes: 20000, compressed: 20000 },
          { path: "wasm/server.wasm.part1", hash: "2".repeat(64), bytes: 10000, compressed: 10000 },
        ];
      });
      expect(check(m)).toBe("ok");
    });

    it.each([
      ["an encoding it does not know", (f: Loose) => (f.encoding = "zstd"), "encoding"],
      ["an encoding without decoded", (f: Loose) => delete f.decoded, "go together"],
      ["decoded without an encoding", (f: Loose) => delete f.encoding, "go together"],
      ["a negative decoded size", (f: Loose) => (f.decoded = -1), "decoded"],
      ["a fractional decoded size", (f: Loose) => (f.decoded = 1.5), "decoded"],
      ["a compressed size other than bytes", (f: Loose) => (f.compressed = 10), "its bytes"],
      [
        "a part whose compressed size is not its bytes",
        (f: Loose) => {
          f.parts = [{ path: "p.part0", hash: "1".repeat(64), bytes: 30000, compressed: 20000 }];
          f.compressed = 20000;
          f.bytes = 30000;
        },
        "compressed",
      ],
    ])("rejects %s", (_name, edit, expected) => {
      expect(check(encoded(edit))).toContain(expected);
    });

    it("may be brotli only where the variant runs WebAssembly, which unpacks it", () => {
      const m = encoded((f) => (f.encoding = "brotli"));
      expect(check(m)).toBe("ok");
      for (const other of [{ runtime: "js" }, { policy: "plain" }]) {
        const n = structuredClone(m);
        Object.assign(n.workers[0].variants[0], other);
        expect(check(n)).toContain("stored as brotli");
      }
    });

    it("rejects an encoded entry", () => {
      const m = encoded();
      m.workers[0].variants[0].entry = "wasm/server.wasm";
      expect(check(m)).toContain("must be stored as it is");
    });
  });

  it.each([
    ["a version it does not know", (m: Loose) => (m.manifest = 2), "manifest"],
    ["an id with capitals", (m: Loose) => (m.id = "OCaml"), "id"],
    ["a path out of the package", (m: Loose) => (m.grammar.path = "../x.json"), "grammar.path"],
    ["an absolute path", (m: Loose) => (m.grammar.path = "/x.json"), "grammar.path"],
    ["a URL as path", (m: Loose) => (m.grammar.path = "https://x/y.json"), "grammar.path"],
    ["a dot segment", (m: Loose) => (m.grammar.path = "a/./b.json"), "grammar.path"],
    [
      "an entry outside the files",
      (m: Loose) => (m.workers[0].variants[0].entry = "x.js"),
      "entry",
    ],
    ["a short hash", (m: Loose) => (m.workers[0].variants[0].files[0].hash = "ab"), "hash"],
    ["letters as word characters", (m: Loose) => (m.editor = { wordChars: "-a" }), "wordChars"],
    [
      "a quote among the brackets",
      (m: Loose) => (m.editor = { brackets: [["'", "'"]] }),
      "editor.brackets: ' closes itself, so it is no bracket: list it in editor.quotes",
    ],
    [
      "a quote of two characters",
      (m: Loose) => (m.editor = { quotes: ["''"] }),
      "editor.quotes[0]",
    ],
    [
      "an indentAfter that ends in a space",
      (m: Loose) => (m.editor = { indentAfter: ["do "] }),
      "editor.indentAfter[0]",
    ],
    ["the editor's module", (m: Loose) => (m.editor = { module: "a.js" }), "editor.module is gone"],
    ["a space as a word character", (m: Loose) => (m.editor = { wordChars: "- " }), "wordChars"],
    [
      "a probe it does not know",
      (m: Loose) => (m.workers[0].variants[0].probes = ["warp"]),
      "probes",
    ],
    [
      "a policy it does not know",
      (m: Loose) => (m.workers[0].variants[0].policy = "none"),
      "policy",
    ],
    [
      "no variants and no remote",
      (m: Loose) => (m.workers[0].variants = []),
      "at least one variant",
    ],
    [
      "a remote build that is not a hash",
      (m: Loose) => (m.workers[0].remote = { build: "abc" }),
      "remote.build",
    ],
    [
      "a remote start under a second",
      (m: Loose) => (m.workers[0].remote = { build: "a".repeat(64), startMs: 999 }),
      "startMs",
    ],
    [
      "a remote start over ten minutes",
      (m: Loose) => (m.workers[0].remote = { build: "a".repeat(64), startMs: 600_001 }),
      "startMs",
    ],
    ["no workers", (m: Loose) => (m.workers = []), "at least one worker"],
    ["two lsp workers", (m: Loose) => m.workers.push({ ...m.workers[0], id: "b" }), "at most one"],
    ["outputs nobody serves", (m: Loose) => (m.workers[0].serves = ["lsp"]), "no worker serves"],
    ["two outputs alike", (m: Loose) => m.outputs.push(m.outputs[0]), "share an id"],
    ["a kind it does not know", (m: Loose) => (m.outputs[0].kinds = ["text/rtf"]), "kinds"],
    [
      "a renderer of a kind in the framework's namespace",
      (m: Loose) => (m.renderers = [{ kind: "application/vnd.playground.x+json", module: "r.js" }]),
      "framework's namespace",
    ],
    ["a trigger it does not know", (m: Loose) => (m.outputs[0].triggers = ["save"]), "triggers"],
    ["a timeout of none", (m: Loose) => (m.outputs[0].timeoutMs = 0), "timeoutMs"],
    ["a trigger-less output", (m: Loose) => (m.outputs[0].triggers = []), "at least one"],
    ["an output of no kind", (m: Loose) => (m.outputs[0].kinds = []), "kinds is empty"],
    [
      "needs without demand",
      (m: Loose) => (m.outputs[0].needs = "selection"),
      "needs belongs to a demand output",
    ],
    [
      "a terminator of two lines",
      (m: Loose) => (m.document = { terminator: "a\nb" }),
      "terminator",
    ],
    ["an empty terminator", (m: Loose) => (m.document = { terminator: "" }), "terminator"],
    [
      "an output that replaces a declared one",
      (m: Loose) => (m.outputs[0].replaces = ["tree"]),
      "still declared",
    ],
    ["a retired output that is declared", (m: Loose) => (m.retired = ["run"]), "retired"],
    ["a language id with capitals", (m: Loose) => (m.languageId = "OCaml"), "languageId"],
    [
      "expected outputs out of the package",
      (m: Loose) => (m.examples[0].expected = { run: "../x" }),
      "expected",
    ],
    [
      "an example's input out of the package",
      (m: Loose) => (m.examples[0].stdin = "../x"),
      "stdin",
    ],
    [
      "an example's file with a path out of its directory",
      (m: Loose) => (m.examples[0].files = [{ path: "../x", source: "x" }]),
      "files",
    ],
    [
      "two files of an example in one place",
      (m: Loose) => (m.examples[0].files = ["x", "./x"].map((path) => ({ path, source: "s" }))),
      '"x" and "./x" are the same file',
    ],
    [
      "a file of an example in another's place",
      (m: Loose) => (m.examples[0].files = ["x", "x/y"].map((path) => ({ path, source: "s" }))),
      '"x" is a file and the directory of "x/y"',
    ],
    [
      "a project file under the reader's own",
      (m: Loose) => (m.project = { main: "x", files: [{ path: "x/y", source: "s" }] }),
      '"x" is a file and the directory of "x/y"',
    ],
    [
      "more arguments than a run takes",
      (m: Loose) => (m.examples[0].argv = Array(65).fill("")),
      "argv",
    ],
  ])("refuses %s", (_, change, expected) => {
    const m = toyManifest();
    change(m);
    expect(check(m)).toContain(expected);
  });

  it.each(["all", "none", "shown"])("refuses an output, a part and a group called %s", (id) => {
    const one = { id, title: "One" };
    const { outputs } = toyManifest() as Loose;
    const [run, ...rest] = outputs;
    const says = `${id} is a word of the page's own (\`tabs\`, \`live\`): give "One" another id`;
    for (const change of [
      { outputs: [run, ...rest, { ...run, ...one }] },
      { outputs: [{ ...run, parts: [{ ...one, kinds: run.kinds }] }, ...rest] },
      { groups: [{ ...one, shows: outputs.map((o: Loose) => o.id) }] },
    ])
      expect(check({ ...toyManifest(), ...change })).toContain(says);
  });
});
