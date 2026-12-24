// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { describe, expect, expectTypeOf, test } from "vitest";
import {
  ATTRIBUTES,
  type AttributeTable,
  contentNames,
  type GLOBAL_CONTENT,
  type PlaygroundAttribute,
} from "./attributes.ts";
import { FENCE_DEFAULTS, wrongDefaults } from "./defaults.ts";
import {
  FENCE_ATTRIBUTES,
  FENCE_LIMITS,
  type AllowableFenceAttribute,
  type Fence,
  type FenceAttribute,
  contentValue,
  fenceAttributes,
  fenceInfo,
  type Marker,
  parseFence,
  printFence,
  printMarkers,
  RESOLVE_LIMITS,
  resolveMarkers,
  textLines,
} from "./fence.ts";

describe("fenceInfo", () => {
  test("splits the language from the meta", () => {
    expect(fenceInfo("python playground id=a")).toEqual({
      lang: "python",
      meta: "playground id=a",
    });
    expect(fenceInfo("  ocaml ")).toEqual({ lang: "ocaml", meta: "" });
    expect(fenceInfo("")).toEqual({ lang: "", meta: "" });
  });
});

describe("parseFence", () => {
  test("reads the documented example", () => {
    const f = parseFence('playground id=area title="Area" {2} ins={3} "math" precompute');
    expect(f.playground).toBe(true);
    expect(f.precompute).toBe(true);
    expect(f.attributes).toEqual({ id: "area", title: "Area" });
    expect(f.markers).toEqual([
      { lines: [2, 2] },
      { lines: [3, 3], type: "ins" },
      { text: "math" },
    ]);
  });

  test("lines, ranges, labels and types", () => {
    expect(parseFence('{1,3-5} del={2} {"A":6-10} mark={7}').markers).toEqual([
      { lines: [1, 1] },
      { lines: [3, 5] },
      { lines: [2, 2], type: "del" },
      { lines: [6, 10], label: "A" },
      { lines: [7, 7] },
    ]);
    // A reversed range is turned round; line 0 and absurd numbers are dropped.
    expect(parseFence("{5-3,0,9999999}").markers).toEqual([{ lines: [3, 5] }]);
  });

  test("a label and a quoted text may hold spaces, words and escapes", () => {
    const f = parseFence('label="a playground readonly" "two words" \'it\\\'s\' ins="x\\"y"');
    expect(f.attributes).toEqual({ label: "a playground readonly" });
    expect(f.playground).toBe(false);
    expect(f.readonly).toBe(false);
    expect(f.markers).toEqual([
      { text: "two words" },
      { text: "it's" },
      { text: 'x"y', type: "ins" },
    ]);
  });

  test("roles, flags and attributes", () => {
    const f = parseFence(
      "setup tests twoslash notes readonly autorun diff bands extra extra lang=python",
    );
    expect(f.role).toBe("setup");
    expect(f.notes).toBe(true);
    expect(f.readonly).toBe(true);
    expect(f.autorun).toBe(true);
    expect(f.diff).toBe(true);
    expect(f.bands).toBe(true);
    // `twoslash` is no word of the framework's: a flag like any other.
    expect(f.flags).toEqual(["twoslash", "extra"]);
    expect("twoslash" in f).toBe(false);
    expect(f.attributes).toEqual({ lang: "python" });
  });

  test("a regex marker is dropped unless the page's author asks for it", () => {
    const meta = '{1} /\\d+/g "x" ins=/a+/i';
    expect(parseFence(meta).markers).toEqual([{ lines: [1, 1] }, { text: "x" }]);
    const kept = parseFence(meta, { regex: true }).markers;
    expect(kept).toHaveLength(4);
    expect(kept[1]).toEqual({ text: /\d+/g });
    expect(kept[3]).toEqual({ text: /a+/i, type: "ins" });
  });

  test("a long, invalid or badly flagged regex is dropped even for the author", () => {
    expect(parseFence(`/${"a".repeat(201)}/`, { regex: true }).markers).toEqual([]);
    expect(parseFence("/(/", { regex: true }).markers).toEqual([]);
    expect(parseFence("/a/x", { regex: true }).markers).toEqual([]);
  });

  test("skips what it does not understand, and what does not close", () => {
    expect(parseFence("{1} garbage {2").markers).toEqual([{ lines: [1, 1] }]);
    expect(parseFence('"open {1}').markers).toEqual([{ lines: [1, 1] }]);
    expect(parseFence("x=y").attributes).toEqual({ x: "y" });
    expect(parseFence("1bad ?? ins=y").flags).toEqual([]);
  });

  test("never sets a prototype", () => {
    const f = parseFence("__proto__=x constructor=y");
    expect(Object.getPrototypeOf(f.attributes)).toBe(Object.prototype);
    expect(f.attributes).toEqual({ constructor: "y" });
  });

  test("is bounded", () => {
    const f = parseFence("{1} ".repeat(5000));
    expect(f.markers.length).toBeLessThanOrEqual(FENCE_LIMITS.markers);
    expect(parseFence(`id=${"a".repeat(5000)}`).attributes["id"]?.length).toBeLessThanOrEqual(
      FENCE_LIMITS.value,
    );
    const many = Array.from({ length: 200 }, (_, i) => `k${i}=v`).join(" ");
    expect(Object.keys(parseFence(many).attributes).length).toBeLessThanOrEqual(
      FENCE_LIMITS.attributes,
    );
  });
});

describe("the fence's words and the attribute table (D139)", () => {
  const table = ATTRIBUTES as AttributeTable;
  const flags = contentNames((c) => c.fence !== undefined).filter(
    (name) => table[name]?.type === "boolean",
  );

  test("the bare words a fence takes are the table's flags a fence sets or may be allowed, and `inputs`", () => {
    // `parseFence` and the Markdown plugins name the flags; a row that gains or loses `fence` fails here.
    const taken = Object.keys(table).filter((name) => !parseFence(name).flags.includes(name));
    expect(taken.sort()).toEqual([...flags, "inputs"].sort());
  });

  test("`name=value` is every other row a fence sets by default, but `markers`", () => {
    const valued = contentNames((c) => c.fence === "default").filter((n) => !flags.includes(n));
    expect(valued.filter((n) => !(FENCE_ATTRIBUTES as readonly string[]).includes(n))).toEqual([
      "markers",
    ]);
  });
});

describe("fenceAttributes", () => {
  test("takes only the allowlist, cleaned", () => {
    const f = parseFence(
      'id=area depends-on="a b" tabs="x y" title="T\u0007x" argv="-n 3" src=http://x scope=s share=1 load=1 remote=x base=/ storage=1 provenance=site',
    );
    expect(fenceAttributes(f)).toEqual({
      id: "area",
      "depends-on": "a b",
      argv: "-n 3",
      title: "T x",
      tabs: "x y",
    });
    expect(fenceAttributes(parseFence("editor=none"))).toEqual({ editor: "none" });
    expect(fenceAttributes(parseFence("editor=plain"))).toEqual({ editor: "plain" });
    expect(fenceAttributes(parseFence("editor=vim"))).toEqual({});
  });

  test("takes a session only where the site's build allows it, and only a session's name (D98)", () => {
    const f = parseFence("session=nb");
    expect(fenceAttributes(f)).toEqual({});
    expect(fenceAttributes(f, ["session"])).toEqual({ session: "nb" });
    for (const name of ["nb:foreign", "-nb", '"a b"', "x".repeat(65)])
      expect(fenceAttributes(parseFence(`session=${name}`), ["session"]), name).toEqual({});
  });

  test("refuses a name that would clobber or break", () => {
    expect(fenceAttributes(parseFence('id="a b"'))).toEqual({});
    expect(fenceAttributes(parseFence('id="1a"'))).toEqual({});
    expect(fenceAttributes(parseFence('depends-on="a b!"'))).toEqual({});
    expect(fenceAttributes(parseFence('tabs="a/b"'))).toEqual({});
    // A tab is an output's or a group's id, or an output's part (D174).
    const tabs = (value: string) => fenceAttributes(parseFence(`tabs="${value}"`)).tabs;
    expect(tabs("result run.figures")).toBe("result run.figures");
    for (const no of [".figures", "run.", "run.a.b", "run.-x"]) expect(tabs(no)).toBeUndefined();
  });

  test("a toolbar from content names controls, and leaves none out: that is the site's (D228)", () => {
    const toolbar = (meta: string) => fenceAttributes(parseFence(meta), ["toolbar"]).toolbar;
    expect(toolbar('toolbar="default copy acme.submit"')).toBe("default copy acme.submit");
    expect(toolbar("toolbar=none")).toBe("none");
    for (const meta of ['toolbar="default -reset"', "toolbar=-run"])
      expect(toolbar(meta), meta).toBeUndefined();
    expect(wrongDefaults({ toolbar: "default -reset" }, FENCE_DEFAULTS)).toBeUndefined();
  });

  test("a list's words are separated by white space, and only those of `inputs` by commas too", () => {
    const allow = ["disable"] as const;
    expect(fenceAttributes(parseFence('disable="hover folding"'), allow)).toEqual({
      disable: "hover folding",
    });
    // The static view's styles and its renderer read the words of the attribute as HTML does.
    expect(fenceAttributes(parseFence("disable=hover,folding"), allow)).toEqual({});
    // The editor's own parts and the code's colours are the site's to turn off (D228).
    for (const word of ["syntax-highlighting", '"hover line-numbers"', "search"])
      expect(fenceAttributes(parseFence(`disable=${word}`), allow), word).toEqual({});
    expect(wrongDefaults({ disable: "hover line-numbers" }, FENCE_DEFAULTS)).toBeUndefined();
    expect(fenceAttributes(parseFence("inputs=stdin,argv"))).toEqual({ inputs: "stdin argv" });
  });

  test("a row's facts are its own keys, whatever another script put on Object.prototype", () => {
    const everywhere = { fence: "default", upgrade: true, static: true };
    const put = { content: everywhere, takes: "text", flag: true, upgrade: true, most: 0 };
    const names = () => contentNames((c) => c.upgrade === true);
    const before = names();
    Object.assign(Object.prototype, put);
    try {
      // The site's own rows stay the site's, and a row takes what it took.
      for (const name of ["storage", "share", "base", "remote", "constructor"])
        expect(contentValue(name, "local"), name).toBeUndefined();
      expect(contentValue("id", "a b")).toBeUndefined();
      expect(contentValue("depends-on", "a b")).toBe("a b");
      expect(names()).toEqual(before);
    } finally {
      for (const key of Object.keys(put)) Reflect.deleteProperty(Object.prototype, key);
    }
  });
});

const markerArb: fc.Arbitrary<Marker> = fc.oneof(
  fc
    .tuple(
      fc.integer({ min: 1, max: 5000 }),
      fc.integer({ min: 0, max: 50 }),
      fc.option(fc.constantFrom("ins" as const, "del" as const), { nil: undefined }),
      fc.option(
        fc.string({ maxLength: 20 }).filter((s) => s !== ""),
        { nil: undefined },
      ),
    )
    .map(
      ([a, d, type, label]): Marker => ({
        lines: [a, a + d],
        ...(type ? { type } : {}),
        ...(label === undefined ? {} : { label }),
      }),
    ),
  fc
    .tuple(
      fc.string({ minLength: 1, maxLength: 30 }),
      fc.option(fc.constantFrom("ins" as const, "del" as const), { nil: undefined }),
    )
    .map(([text, type]): Marker => ({ text, ...(type ? { type } : {}) })),
);

describe("properties", () => {
  test("a parse prints back", async () => {
    await fc.assert(
      fc.property(fc.string({ maxLength: 400 }), (meta) => {
        const once = parseFence(meta, { regex: true });
        expect(parseFence(printFence(once), { regex: true })).toEqual(once);
        const plain = parseFence(meta);
        expect(plain.markers.every((m) => !("text" in m) || typeof m.text === "string")).toBe(true);
        expect(parseFence(printFence(plain))).toEqual(plain);
      }),
      { numRuns: 500 },
    );
  });

  test("constructed markers print back", async () => {
    await fc.assert(
      fc.property(fc.array(markerArb, { maxLength: 20 }), (markers) => {
        expect(parseFence(printMarkers(markers)).markers).toEqual(markers);
      }),
      { numRuns: 300 },
    );
  });

  test("a regex prints back, whatever its slashes", () => {
    for (const source of ["a/b", "\\d+", "a b", "x\\\\", "(?:)"]) {
      const f: Fence = { ...parseFence(""), markers: [{ text: new RegExp(source, "gi") }] };
      expect(parseFence(printFence(f), { regex: true }).markers).toEqual(f.markers);
    }
    // A slash inside a class is escaped on the way out: the same expression.
    const [slash] = parseFence(printFence({ ...parseFence(""), markers: [{ text: /[/]/ }] }), {
      regex: true,
    }).markers;
    expect(slash && "text" in slash && (slash.text as RegExp).test("/")).toBe(true);
  });

  test("resolved ranges stay inside the text", async () => {
    await fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.string({ maxLength: 100 }), (text, meta) => {
        const { markers } = parseFence(`{1-3} {2,9000} ${meta}`, { regex: true });
        const lines = textLines(text);
        const found = resolveMarkers(text, markers);
        for (const l of found.lines) {
          expect(l.from).toBeGreaterThanOrEqual(1);
          expect(l.from).toBeLessThanOrEqual(l.to);
          expect(l.to).toBeLessThanOrEqual(lines.length);
        }
        for (const w of found.words) {
          const line = lines[w.line - 1];
          expect(line).toBeDefined();
          expect(w.start).toBeGreaterThanOrEqual(0);
          expect(w.start).toBeLessThan(w.end);
          expect(w.end).toBeLessThanOrEqual((line as string).length);
        }
        expect(found.words.length).toBeLessThanOrEqual(RESOLVE_LIMITS.words);
      }),
      { numRuns: 300 },
    );
  });

  test("a word mark is the word", async () => {
    await fc.assert(
      fc.property(
        fc.string({ maxLength: 200 }),
        fc.string({ minLength: 1, maxLength: 4 }),
        (text, word) => {
          const lines = textLines(text);
          for (const w of resolveMarkers(text, [{ text: word }]).words)
            expect((lines[w.line - 1] as string).slice(w.start, w.end)).toBe(word);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("resolveMarkers", () => {
  const code = "import math\nr = 2\nprint(math.pi * r ** 2)\n";

  test("lines are clipped to the text and counted from 1", () => {
    expect(
      resolveMarkers(code, [
        { lines: [2, 2] },
        { lines: [3, 9], type: "ins", label: "A" },
        { lines: [4, 5] },
      ]).lines,
    ).toEqual([
      { from: 2, to: 2, type: "mark" },
      { from: 3, to: 3, type: "ins", label: "A" },
    ]);
  });

  test("words are found on every line, by column", () => {
    expect(resolveMarkers(code, [{ text: "math" }, { text: /r\b/, type: "del" }]).words).toEqual([
      { line: 1, start: 7, end: 11, type: "mark" },
      { line: 3, start: 6, end: 10, type: "mark" },
      { line: 2, start: 0, end: 1, type: "del" },
      { line: 3, start: 16, end: 17, type: "del" },
    ]);
  });

  test("every type marks lines and words, and a label belongs to the first line", () => {
    const text = "one\ntwo two\nthree";
    const found = resolveMarkers(text, [
      { lines: [1, 2], type: "del", label: "old" },
      { text: "two", type: "ins" },
      { text: "e" },
    ]);
    expect(found.lines).toEqual([{ from: 1, to: 2, type: "del", label: "old" }]);
    expect(found.words.filter((w) => w.type === "ins")).toEqual([
      { line: 2, start: 0, end: 3, type: "ins" },
      { line: 2, start: 4, end: 7, type: "ins" },
    ]);
    expect(found.words.filter((w) => w.type === "mark").map((w) => [w.line, w.start])).toEqual([
      [1, 2],
      [3, 3],
      [3, 4],
    ]);
  });

  test("an empty match does not loop, and a regex is not run on a huge text", () => {
    expect(resolveMarkers("abc", [{ text: /x*/ }]).words).toEqual([]);
    expect(resolveMarkers("a".repeat(RESOLVE_LIMITS.regexText + 1), [{ text: /a/ }]).words).toEqual(
      [],
    );
  });
});

/** The rows of the attribute table whose `content.fence` is `Level`, written `name=value`. */
type FenceRows<Level> = {
  [K in PlaygroundAttribute]: (typeof ATTRIBUTES)[K] extends {
    readonly type: "string" | "words" | "number" | "duration-ms";
    readonly content: { readonly fence: Level };
  }
    ? K
    : never;
}[PlaygroundAttribute];

/** The rows of the attribute table whose `content.fence` is `Level`, of any type. */
type AnyRows<Level> = {
  [K in PlaygroundAttribute]: (typeof ATTRIBUTES)[K] extends {
    readonly content: { readonly fence: Level };
  }
    ? K
    : never;
}[PlaygroundAttribute];

describe("the fence attribute names", () => {
  test("are the table's rows, spelled out in the types", () => {
    expectTypeOf<FenceAttribute>().toEqualTypeOf<
      keyof typeof GLOBAL_CONTENT | Exclude<FenceRows<"default">, "markers">
    >();
    // What a site's build may allow: the `name=value` rows and the flags.
    expectTypeOf<AllowableFenceAttribute>().toEqualTypeOf<AnyRows<"allow">>();
  });
});
