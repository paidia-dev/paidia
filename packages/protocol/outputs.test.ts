// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it, test } from "vitest";
import { MAX_AREA_RANGES, MAX_AREAS } from "./areas.ts";
import {
  checkItem,
  checkRunInputs,
  defaultTimeout,
  documentContextParams,
  type Item,
  MAX_IMAGE_BOX_SIDE,
  MAX_FILE_DATA_LENGTH,
  MAX_IMAGE_DATA_LENGTH,
  MAX_STEP_ITEMS,
  MAX_TRACE_LENGTH,
  MAX_TRACE_STEPS,
  outputDecl,
  produceParams,
  tallyOf,
  TRACE_KIND,
  type Tree,
} from "./outputs.ts";
import { validateItems } from "./items.ts";
import { itemsToText } from "./items-text.ts";
import { is, validate } from "./schema.ts";
import { MAX_CUE_TEXT_LENGTH, MAX_SOUND_CUES, MAX_SOUND_DATA_LENGTH, SOUND_KIND } from "./sound.ts";
import {
  MAX_STATE_CELLS,
  MAX_STATE_GROUPS,
  MAX_STATE_NAME_LENGTH,
  MAX_STATE_VALUE_LENGTH,
  STATE_KIND,
} from "./state.ts";

const ok = (v: unknown) => typeof checkItem(v) !== "string";

describe("items", () => {
  it("accepts each known kind with its data", () => {
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
    expect(ok({ kind: "text/plain", data: "hello" })).toBe(true);
    expect(
      ok({ kind: "text/x-ansi", data: { stream: "stderr", text: "\u001b[31mno\u001b[0m" } }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.code+json",
        data: { language: "ocaml", text: "let x = 1", mappings: [{ from: range, to: range }] },
      }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.tree+json",
        data: {
          label: "app",
          children: [
            { label: "x", range },
            { label: "y", children: [] },
          ],
        },
        actions: [{ id: "apply", title: "Apply ⊸R", args: { rule: "lolli-r" } }],
        ref: "proof-1",
        id: "proof",
      }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.graph+json",
        data: {
          nodes: [{ id: "a", label: "a" }],
          edges: [{ from: "a", to: "a" }],
          layout: "layered",
        },
      }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.table+json",
        data: {
          columns: ["A", "¬A"],
          rows: [
            [true, false],
            [null, 1],
          ],
          ranges: [range, null],
        },
      }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.verdicts+json",
        data: [{ name: "Reverses a list", ok: false, message: "got [1]" }],
      }),
    ).toBe(true);
    expect(ok({ kind: "application/vnd.prover.countermodel+json", data: { worlds: 3 } })).toBe(
      true,
    );
  });

  it("takes a diagnostic whatever its `codeDescription` holds (D169)", () => {
    const at = { line: 0, character: 0 };
    const kind = "application/vnd.playground.diagnostics+json";
    const told = { range: { start: at, end: at }, message: "no", code: "E1" };
    for (const codeDescription of [{ href: "https://docs.test/E1" }, { href: 1 }, "E1", null])
      expect(ok({ kind, data: [{ ...told, codeDescription }] })).toBe(true);
  });

  it("refuses data that does not fit its kind, and unknown kinds", () => {
    expect(ok({ kind: "text/plain", data: 3 })).toBe(false);
    expect(ok({ kind: "text/x-ansi", data: { stream: "stdin", text: "" } })).toBe(false);
    expect(
      ok({ kind: "application/vnd.playground.tree+json", data: { label: "a", children: [1] } }),
    ).toBe(false);
    const table = { columns: ["A"], rows: [[1]] };
    for (const ranges of [[1], [{ start: 1, end: 2 }], {}])
      expect(
        ok({ kind: "application/vnd.playground.table+json", data: { ...table, ranges } }),
      ).toBe(false);
    for (const word of ["", " ", "a\nb", '"NULL"', 0, "N".repeat(33)])
      expect(
        ok({ kind: "application/vnd.playground.table+json", data: { ...table, null: word } }),
      ).toBe(false);
    expect(ok({ kind: "text/rtf", data: "" })).toBe(false);
    expect(ok({ kind: "application/x-evil", data: "" })).toBe(false);
  });

  it("takes a kind of a later version where the item has a text, which every copy as text shows (D211)", () => {
    const wave = { kind: "audio/flac", data: { base64: "" }, text: "a beep" };
    expect(checkItem(wave)).toBe(wave);
    expect(itemsToText([wave])).toBe("a beep\n");
    expect(checkItem({ ...wave, text: undefined })).toContain("audio/flac is no kind this version");
    expect(typeof checkItem({ ...wave, kind: "a beep" })).toBe("string");
    expect(ok({ kind: TRACE_KIND, data: { steps: [{ items: [wave] }] } })).toBe(true);
    // A kind with a text form of its own keeps it.
    const table = { columns: ["A"], rows: [[1]] };
    const kind = "application/vnd.playground.table+json";
    expect(itemsToText([{ kind, data: table, text: "one" }])).toBe("A\n1\n");
  });

  it("takes the language of an item's words as a tag, a step's item's too (D266)", () => {
    const text = (lang: unknown) => ({ kind: "text/plain", data: "はい", lang });
    const step = (lang: unknown) => ({
      kind: TRACE_KIND,
      data: { steps: [{ items: [text(lang)] }] },
    });
    for (const lang of ["ja", "pt-BR", "zh-Hans-TW"])
      for (const it of [text(lang), step(lang)]) expect(checkItem(it)).toBe(it);
    for (const lang of ["", "Japanese!", 'ja" onclick="x', 7, null])
      for (const it of [text(lang), step(lang)])
        expect(checkItem(it), String(lang)).toMatch(/lang/);
  });

  it("prints a cell without a value in its table's word, and a text that is the word in quotes (D236)", () => {
    const kind = "application/vnd.playground.table+json";
    const rows = [[null, "", "NULL", '"NULL"', "NULLS", 0]];
    const table = { columns: ["n"], rows, null: "NULL" };
    expect(checkItem({ kind, data: table })).toMatchObject({ data: table });
    expect(itemsToText([{ kind, data: table }])).toBe('n\nNULL\t\t"NULL"\t"""NULL"""\tNULLS\t0\n');
    expect(itemsToText([{ kind, data: { columns: ["n"], rows } }])).toBe(
      'n\n\t\tNULL\t"NULL"\tNULLS\t0\n',
    );
  });

  it("prints why a verdict is bad: its message, what was expected and what came (D193)", () => {
    const kind = "application/vnd.playground.verdicts+json";
    const data = [
      { name: "a", ok: true, expected: "1", got: "1" },
      { name: "b", ok: false, expected: "4", got: "0" },
      { name: "c", ok: false, message: "sum", expected: "4", got: "0" },
      { name: "d", ok: false, got: "" },
      { name: "e", ok: false },
      { name: "f", ok: false, skipped: "slow" },
      { name: "g", ok: false, skipped: "" },
    ];
    expect(itemsToText([{ kind, data }])).toBe(
      "ok a\nFAIL b: expected 4, got 0\nFAIL c: sum: expected 4, got 0\nFAIL d: got \nFAIL e\nSKIP f: slow\nSKIP g\n",
    );
    expect(tallyOf(data)).toEqual({ passed: 1, total: 5 });
    // A skipped test has not passed, whatever the page makes of the word (D237).
    expect(checkItem({ kind, data: [{ name: "f", ok: true, skipped: "slow" }] })).toMatch(
      /a skipped test has not passed: its ok is false/,
    );
    expect(ok({ kind, data: [{ name: "b", ok: false, expected: 4 }] })).toBe(false);
  });

  it("lets a clear carry no data of its kind", () => {
    expect(ok({ kind: "text/plain", op: "clear", id: "progress", data: null })).toBe(true);
  });

  it("times a run out after 5 s and a change after 2 s, unless declared", () => {
    const o = { id: "run", title: "Run", triggers: ["run" as const], kinds: [] };
    expect(defaultTimeout(o, "run")).toBe(5000);
    expect(defaultTimeout(o, "change")).toBe(2000);
    expect(defaultTimeout({ ...o, timeoutMs: 100 }, "run")).toBe(100);
  });

  it("checks a tree of 5,000 levels to its last node and prints it whole, and refuses a deeper one", () => {
    const deep = (leaf: object) => {
      let data = leaf;
      for (let i = 0; i < 4999; i++) data = { label: "n", children: [data] };
      return { kind: "application/vnd.playground.tree+json", data };
    };
    const tree = deep({ label: "leaf" });
    expect(checkItem(tree)).toBe(tree);
    expect(itemsToText([tree as Item]).endsWith(" leaf\n")).toBe(true);
    expect(checkItem(deep({ label: 1 }))).toMatch(/\.label: expected a string/);
    expect(checkItem(deep({ label: "n", children: [{ label: "leaf" }] }))).toMatch(/nested deeper/);
  });

  it("refuses an item in one short sentence, however much is wrong with it, and never throws", () => {
    const kind = "application/vnd.playground.tree+json";
    const deep = (children: unknown[], levels: number) => {
      let data: object = { label: "n", children };
      for (let i = 0; i < levels; i++) data = { label: "n", children: [data] };
      return { kind, data };
    };
    const self: { label: string; children: unknown[] } = { label: "c", children: [] };
    self.children = [self, self];
    const wrong: [string, unknown][] = [
      ["a wide and deep tree", deep(Array(100_000).fill({ label: 1 }), 1500)],
      ["a deeper one", deep(Array(20_000).fill(1), 4900)],
      [
        "each label",
        { kind, data: JSON.parse(`${'{"label":1,"children":['.repeat(4990)}${"]}".repeat(4990)}`) },
      ],
      ["a node twice its own child", { kind, data: self }],
      [
        "a table",
        {
          kind: "application/vnd.playground.table+json",
          data: { columns: [], rows: [Array(1_000_000).fill({})] },
        },
      ],
      [
        "a trace with a number that is no JSON",
        { kind: TRACE_KIND, data: { steps: [{ items: [{ kind: "acme.x/y", data: 1n }] }] } },
      ],
    ];
    const good = { kind: "text/plain", data: "good" };
    for (const [what, item] of wrong) {
      const { items, errors } = validateItems([good, item]);
      expect(items, what).toEqual([good]);
      expect(errors[0]?.message.length, what).toBeLessThan(1000);
    }
    expect(checkItem(wrong[1]?.[1])).toMatch(/^data\.children\[0\].*…/);
    expect(checkItem(wrong[1]?.[1])).toMatch(/; and at least 97 more$/);
    // One node in several places is no fault, and is checked once.
    let data: object = { label: "leaf" };
    for (let i = 0; i < 60; i++) data = { label: "n", children: [data, data] };
    expect(typeof checkItem({ kind, data })).toBe("object");
  });

  it("prints a deep and wide tree in a text no longer than the tree allows", () => {
    let data: Tree = { label: "", children: Array.from({ length: 20_000 }, () => ({ label: "" })) };
    for (let i = 0; i < 4900; i++) data = { label: "n", children: [data] };
    const text = itemsToText([{ kind: "application/vnd.playground.tree+json", data }]);
    expect(text.length).toBeLessThan(4_000_000);
    expect(text.split("\n")).toHaveLength(24_902);
  });
});

describe("raster images (D168)", () => {
  const base64 = (...bytes: (string | number[])[]) =>
    Buffer.concat(bytes.map((b) => Buffer.from(b as string, "latin1"))).toString("base64");
  const webp = (size: number[]) => base64("RIFF", size, "WEBP", "VP8 ");
  const files = {
    "image/png": [base64([0x89], "PNG\r\n", [0x1a], "\n", [0, 0, 0, 13], "IHDR", [0, 0])],
    "image/jpeg": [0xdb, 0xe0, 0xe1, 0xff].map((next) => base64([0xff, 0xd8, 0xff, next], "x")),
    // The four bytes of the size are any.
    "image/webp": Array.from({ length: 256 }, (_, b) => webp([b, 255 - b, b ^ 0x5a, b])),
  };
  const png = files["image/png"][0] as string;
  const image = (file: unknown, more: object = {}, kind = "image/png") =>
    checkItem({ kind, data: { base64: file, alt: "a plot", ...more } });

  it("take a file that begins as its kind does, and no other", () => {
    for (const kind of Object.keys(files))
      for (const [other, all] of Object.entries(files))
        for (const data of all)
          expect(typeof image(data, {}, kind), `${other} as ${kind}`).toBe(
            kind === other ? "object" : "string",
          );
    // Every bit of a signature counts.
    const signatures = {
      "image/png": [0, 1, 2, 3, 4, 5, 6, 7],
      "image/jpeg": [0, 1, 2],
      "image/webp": [0, 1, 2, 3, 8, 9, 10, 11],
    };
    for (const [kind, places] of Object.entries(signatures))
      for (const place of places)
        for (let bit = 1; bit < 256; bit *= 2) {
          const bytes = Buffer.from(files[kind as keyof typeof files][0] as string, "base64");
          bytes[place] = (bytes[place] as number) ^ bit;
          expect(typeof image(bytes.toString("base64"), {}, kind), `${kind} ${place}`).toBe(
            "string",
          );
        }
    expect(ok({ kind: "image/gif", data: { base64: base64("GIF89a"), alt: "" } })).toBe(false);
  });

  it("refuse a URL, text that is not base64, and data past the limit", () => {
    for (const data of [
      "https://example.com/a.png",
      "blob:https://example.com/1",
      `data:image/png;base64,${png}`,
      `${png}\n`,
      `${png} `,
      `${png}A`,
      `${png}=AAA`,
      `${png}A===`,
      "",
      { url: "https://example.com/a.png" },
    ])
      expect(typeof image(data), JSON.stringify(data)).toBe("string");
    expect(image("https://example.com/a.png")).toBe(
      "data.base64: does not begin as a PNG file in base64 does",
    );
    expect(image(`${png}\n`)).toBe(
      "data.base64: not base64: the standard alphabet with its padding, and no line break",
    );
    const longest = png.padEnd(MAX_IMAGE_DATA_LENGTH, "A");
    expect(typeof image(longest)).toBe("object");
    expect(image(`${longest}AAAA`)).toBe(`data.base64: longer than ${MAX_IMAGE_DATA_LENGTH}`);
  });

  it("are open, as every kind's data is: a key of a later version is no mistake (D159)", () => {
    expect(typeof image(png, { caption: "Fig. 1" })).toBe("object");
  });

  it("need an alt, empty at least, and take a box of whole pixels", () => {
    expect(image(png, { alt: undefined })).toBe("data.alt: missing");
    expect(typeof image(png, { alt: "", width: 1, height: MAX_IMAGE_BOX_SIDE })).toBe("object");
    for (const side of [0, -1, 1.5, "10", MAX_IMAGE_BOX_SIDE + 1])
      for (const box of [
        { width: side, height: 1 },
        { width: 1, height: side },
      ])
        expect(typeof image(png, box), JSON.stringify(box)).toBe("string");
    for (const one of [{ width: 1 }, { height: 1 }])
      expect(image(png, one)).toBe(
        "data: width and height go together: it has one without the other",
      );
  });
});

test("the areas of a picture (D268)", () => {
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
  const area = { box: [0, -1.5, 20, 10], ranges: [range], label: "a" };
  const svg = (...areas: object[]) => ({ kind: "image/svg+xml", data: "<svg/>", areas });
  const wrong = (bad: object) => checkItem(svg(area, { ...area, ...bad }));
  // What a later version adds to an area says nothing to this one.
  expect(ok(svg(area, { ...area, circle: 5 }))).toBe(true);
  expect(ok({ kind: TRACE_KIND, data: { steps: [{ items: [svg(area)] }] } })).toBe(true);
  expect(checkItem({ ...svg(area), kind: "text/plain" })).toMatch(/^areas: only a picture/);
  expect(wrong({ box: [0, 0, 20] })).toBe("areas[1].box: expected an array of 4");
  expect(wrong({ box: [0, 0, Number.NaN, 1] })).toMatch(/^areas\[1\]\.box\[2\]/);
  expect(wrong({ box: [0, 0, 1, -1] })).toMatch(/^areas\[1\]\.box\[3\]/);
  expect(wrong({ ranges: [] })).toBe("areas[1]: an area has at least one range");
  expect(wrong({ label: "" })).toMatch(/^areas\[1\]\.label/);
  expect(checkItem(svg(...Array.from({ length: MAX_AREAS + 1 }, () => area)))).toMatch(
    /^areas: more than/,
  );
  const full = { ...area, ranges: Array.from({ length: MAX_AREA_RANGES / 4 }, () => range) };
  expect(ok(svg(full, full, full, full))).toBe(true);
  expect(checkItem(svg(full, full, full, full, area))).toMatch(/^areas: more than 20000 ranges/);
});

describe("a file for the reader (D194)", () => {
  const file = (data: object) =>
    checkItem({ kind: "application/vnd.playground.file+json", data: { name: "a.csv", ...data } });

  it("is a name and base64, an empty file too, and nothing longer than the limit", () => {
    for (const base64 of ["", "YQ==", "YWI=", "A".repeat(MAX_FILE_DATA_LENGTH)])
      expect(typeof file({ base64 })).toBe("object");
    for (const base64 of [undefined, "YQ", "YQ==\n", "https://example.com/a.csv", "_-=="])
      expect(typeof file({ base64 }), base64).toBe("string");
    expect(file({ base64: "A".repeat(MAX_FILE_DATA_LENGTH + 4) })).toBe(
      `data.base64: longer than ${MAX_FILE_DATA_LENGTH}`,
    );
    for (const name of ["", "x".repeat(256), 3])
      expect(typeof file({ base64: "", name })).toBe("string");
  });
});

describe("the state of a program (D256)", () => {
  const state = (...cells: object[]) =>
    checkItem({ kind: STATE_KIND, data: { groups: [{ title: "Registers", cells }] } });

  it("is groups of values, each with what it was, a note and a range, and prints a line for each", () => {
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
    const item = state(
      { name: "rax", value: "6", was: "3", note: "0x6", range },
      { value: "a\nb", was: null },
      { name: "rdi", value: "0" },
    );
    expect(typeof item).toBe("object");
    expect(itemsToText([item as Item])).toBe("Registers\nrax: 6 (0x6), was 3\na b, new\nrdi: 0\n");
    const stack = { layout: "stack", cells: [{ value: "1" }] };
    expect(typeof checkItem({ kind: STATE_KIND, data: { groups: [stack] } })).toBe("object");
  });

  it("says for a drawing what is split, what points where, and what is not used (D271)", () => {
    const item = checkItem({
      kind: STATE_KIND,
      data: {
        groups: [
          {
            cells: [
              { name: "xmm0", value: "1.0 2.0 3.0 4.0", count: 4, size: 16 },
              { name: "rsi", value: "0x402004", to: { name: "0x402000 numbers", index: 1 } },
              { name: "flags", value: "ZF", flags: ["ZF", "CF"] },
              { name: "r8", value: "0", unused: true },
            ],
          },
          { layout: "stack", room: 16, cells: [{ value: "3", section: "fact" }] },
        ],
      },
    });
    expect(typeof item).toBe("object");
    // None of it is in the text, which the values say in full.
    expect(itemsToText([item as Item])).toBe(
      "xmm0: 1.0 2.0 3.0 4.0\nrsi: 0x402004\nflags: ZF\nr8: 0\n3\n",
    );
    for (const cell of [
      { count: -1 },
      { count: MAX_STATE_CELLS + 1 },
      { size: 0 },
      { to: "rax" },
      { to: { name: "a", index: -1 } },
      { flags: "ZF CF" },
      { unused: false },
      { section: 1 },
    ])
      expect(typeof state({ value: "", ...cell }), JSON.stringify(cell)).toBe("string");
  });

  it("refuses a value that is no text, another layout, and more than a host takes", () => {
    for (const cell of [{}, { value: 6 }, { value: "6", was: 3 }, { value: "6", range: {} }])
      expect(typeof state(cell), JSON.stringify(cell)).toBe("string");
    const cells = Array.from({ length: MAX_STATE_CELLS + 1 }, () => ({ value: "" }));
    expect(typeof state(...cells)).toBe("string");
    expect(typeof state(...cells.slice(1))).toBe("object");
    expect(typeof state({ value: "x".repeat(MAX_STATE_VALUE_LENGTH + 1) })).toBe("string");
    for (const name of ["name", "note"])
      expect(typeof state({ value: "", [name]: "x".repeat(MAX_STATE_NAME_LENGTH + 1) })).toBe(
        "string",
      );
    const groups = (length: number, group: object) =>
      typeof checkItem({ kind: STATE_KIND, data: { groups: Array.from({ length }, () => group) } });
    expect(groups(1, { layout: "row", cells: [] })).toBe("string");
    expect(groups(MAX_STATE_GROUPS, { cells: [] })).toBe("object");
    expect(groups(MAX_STATE_GROUPS + 1, { cells: [] })).toBe("string");
  });
});

describe("a sound (D258)", () => {
  // The head of a WAV file of the length that `byte` begins.
  const wav = (byte: number, form = "WAVE") =>
    Buffer.from(
      ["RIFF", String.fromCharCode(byte, 0, 255, 1), form, "fmt \u0010\0"].join(""),
      "latin1",
    ).toString("base64");
  const sound = (data: object) =>
    checkItem({ kind: SOUND_KIND, data: { base64: wav(36), alt: "A tone", ...data } });
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };

  it("is a WAV file with words, and cues in the order in which they begin", () => {
    for (const byte of [0, 36, 255]) expect(typeof sound({ base64: wav(byte) })).toBe("object");
    const cues = [{ startMs: 0, endMs: 9.5, range, text: "do " }, { startMs: 5 }, { startMs: 5 }];
    expect(typeof sound({ cues })).toBe("object");
    expect(sound({ base64: wav(36, "WEBP") })).toMatch(/begin as a WAV file/);
    expect(sound({ alt: "" })).toMatch(/^data\.alt: shorter/);
    expect(sound({ cues: [{ startMs: 5 }, { startMs: 4 }] })).toBe(
      "data: cue 2 begins before the one above it",
    );
    expect(sound({ cues: [{ startMs: 5, endMs: 4 }] })).toBe("data: cue 1 ends before it begins");
    for (const bad of [{}, { startMs: -1 }, { startMs: 0, range: 3 }, { startMs: 0, text: 3 }])
      expect(typeof sound({ cues: [bad] }), JSON.stringify(bad)).toBe("string");
  });

  it("has the wave of each of its tracks, if the package tells it (D269)", () => {
    const track = { title: "Piano", wave: [0, 0.5, 1] };
    expect(typeof sound({ tracks: [track, { wave: [] }] })).toBe("object");
    expect(typeof sound({ tracks: Array(16).fill({ ...track, wave: Array(1000).fill(1) }) })).toBe(
      "object",
    );
    for (const [bad, where] of [
      [Array(17).fill(track), "data.tracks"],
      [[{ ...track, wave: Array(1001).fill(1) }], "data.tracks[0].wave"],
      [[{ ...track, wave: [1.01] }], "data.tracks[0].wave[0]"],
      [[{ ...track, wave: [-0.1] }], "data.tracks[0].wave[0]"],
      [[{ ...track, title: "" }], "data.tracks[0].title"],
      [[{ ...track, title: "x".repeat(101) }], "data.tracks[0].title"],
    ] as const)
      expect(sound({ tracks: bad }), where).toContain(where);
  });

  it("is, as text, what is heard and then what is said", () => {
    const cues = [{ startMs: 0, text: "do " }, { startMs: 5 }, { startMs: 9, text: "re" }];
    const text = (data: object) =>
      itemsToText([{ kind: SOUND_KIND, data: { base64: wav(36), alt: "A scale", ...data } }]);
    expect([text({ cues }), text({})]).toEqual(["A scale\ndo re\n", "A scale\n"]);
  });

  it("has at most the limits of its file, cues and words", () => {
    const cues = (length: number, text = "") =>
      typeof sound({ cues: Array.from({ length }, () => ({ startMs: 0, text })) });
    expect([cues(MAX_SOUND_CUES), cues(MAX_SOUND_CUES + 1)]).toEqual(["object", "string"]);
    expect(cues(1, "x".repeat(MAX_CUE_TEXT_LENGTH + 1))).toBe("string");
    const file = (length: number) => typeof sound({ base64: wav(36).padEnd(length, "A") });
    expect([file(MAX_SOUND_DATA_LENGTH), file(MAX_SOUND_DATA_LENGTH + 4)]).toEqual([
      "object",
      "string",
    ]);
  });
});

describe("the steps of a run (D198)", () => {
  const TRACE = "application/vnd.playground.trace+json";
  const text = { kind: "text/plain", data: "x = 1" };
  const trace = (data: object) => checkItem({ kind: TRACE, data });
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };

  it("is steps, each with a title, a range and items of any kind but a trace", () => {
    expect(
      typeof trace({
        steps: [
          { items: [text] },
          { title: "i = 2", range, items: [text, { ...text, source: range }] },
          { items: [] },
        ],
        more: true,
      }),
    ).toBe("object");
    expect(trace({ steps: [] })).toBe("data: a trace has at least one step");
    expect(trace({ steps: [{ items: [] }], start: 1 })).toMatch(
      /start is 1, and the steps go from 0 to 0/,
    );
    for (const bad of [{ title: "" }, { range: { start: 1 } }, { items: undefined }, { items: 3 }])
      expect(typeof trace({ steps: [{ items: [], ...bad }] }), JSON.stringify(bad)).toBe("string");
    for (const more of [false, 0, 5])
      expect(typeof trace({ steps: [{ items: [] }], more }), String(more)).toBe("string");
  });

  it("holds each item to the checks it has alone", () => {
    const table = {
      kind: "application/vnd.playground.table+json",
      data: { columns: "a", rows: [] },
    };
    expect(trace({ steps: [{ items: [text] }, { items: [table] }] })).toMatch(
      /^data\.steps\[1\]\.items\[0\]: data\.columns: expected an array/,
    );
    const found = trace({
      steps: [{ items: [{ kind: "text/x-ansi", data: { stream: "x", text: "" } }] }],
    });
    expect(found).toMatch(/stream/);
    expect(
      typeof trace({ steps: [{ items: [{ kind: "image/png", data: { base64: "x", alt: "" } }] }] }),
    ).toBe("string");
  });

  it("takes of an item the kind, the data, the text, the source and the areas alone, and no trace within one", () => {
    for (const member of ["id", "op", "ref", "actions", "tags"])
      expect(
        trace({ steps: [{ items: [{ ...text, [member]: member === "actions" ? [] : "a" }] }] }),
        member,
      ).toBe(
        `data.steps[0].items[0]: a step's item has no ${member}: it is a kind, its data, its text, its language, its source and its areas`,
      );
    expect(trace({ steps: [{ items: [{ kind: TRACE, data: { steps: [{ items: [] }] } }] }] })).toBe(
      "data.steps[0].items[0]: a step holds no trace",
    );
  });

  it("has at most the limits of its steps, items and bytes, and says which it passed", () => {
    const step = { items: [] };
    expect(typeof trace({ steps: Array.from({ length: MAX_TRACE_STEPS }, () => step) })).toBe(
      "object",
    );
    expect(trace({ steps: Array.from({ length: MAX_TRACE_STEPS + 1 }, () => step) })).toBe(
      `data.steps: more than ${MAX_TRACE_STEPS} items`,
    );
    expect(
      trace({ steps: [{ items: Array.from({ length: MAX_STEP_ITEMS + 1 }, () => text) }] }),
    ).toBe(`data.steps[0].items: more than ${MAX_STEP_ITEMS} items`);
    const big = { kind: "text/plain", data: "x".repeat(MAX_TRACE_LENGTH / 2) };
    expect(trace({ steps: [{ items: [big] }, { items: [big] }] })).toMatch(
      /longer than 4194304 characters/,
    );
    // To the character, as JSON writes it.
    const table = {
      columns: ['"a"', ""],
      rows: [
        [1, null],
        [true, "\u0001é"],
      ],
    };
    const steps = (pad: number) => [
      { title: "t", items: [{ kind: "application/vnd.playground.table+json", data: table }] },
      { items: [{ kind: "text/plain", data: "x".repeat(pad) }] },
    ];
    const pad = MAX_TRACE_LENGTH - JSON.stringify(steps(0)).length;
    expect(typeof trace({ steps: steps(pad) })).toBe("object");
    expect(trace({ steps: steps(pad + 1) })).toMatch(/longer than/);
  });
});

describe("produce params", () => {
  const base = { output: "run", textDocument: { uri: "playground:///a.ml" }, trigger: "run" };

  it("takes a text of the run's own with the line where its code starts, never one of the two", () => {
    const own = (more: object) =>
      is(produceParams, { ...base, textDocument: { ...base.textDocument, ...more } });
    expect(own({})).toBe(true);
    expect(own({ text: "x", firstLine: 12 })).toBe(true);
    for (const wrong of [{ text: "x" }, { firstLine: 1 }, { text: "x", firstLine: -1 }])
      expect(own(wrong)).toBe(false);
  });
});

describe("the files beside a document (D179)", () => {
  /** What is wrong with a document that has files of these names. */
  const wrong = (...names: string[]) => {
    const files = names.map((name) => ({ name, text: "" }));
    const offsets = { firstLine: 0, codeStart: 0, afterLength: 0 };
    const textDocument = { uri: "playground:///1/main.toy", version: 1 };
    const read = validate(documentContextParams, { textDocument, ...offsets, files });
    return read.ok ? undefined : read.issues.map(({ message }) => message).join();
  };

  it("lie on one disk: each name is a file's, no two are one place, none is another's directory", () => {
    expect(wrong("./a", "b//c", "b/d", ".e", "f.", "..g")).toBeUndefined();
    for (const name of [".", "./", "a/", "a/."])
      expect(wrong(name), name).toContain("is not a relative path of a file");
    for (const [one, two] of [
      ["a", "./a"],
      ["main.c", "./main.c"],
      ["lib/a", "lib//a"],
      ["a/./b", "a/b"],
    ] as const)
      expect(wrong(one, "x", two)).toContain(`"${one}" and "${two}" are the same file`);
    expect(wrong("a", "a")).toContain('"a" is there twice');
    expect(wrong("./a/b", "a")).toContain('"a" is a file and the directory of "./a/b"');
  });
});

describe("a session (D145)", () => {
  const decl = { id: "run", title: "Run", triggers: ["run"], kinds: ["text/plain"] };

  it("is declared by an output, named by a run, and sent only to an output that keeps one", () => {
    expect(is(outputDecl, { ...decl, session: true })).toBe(true);
    expect(is(outputDecl, { ...decl, session: "yes" })).toBe(false);
    const run = { output: "run", textDocument: { uri: "playground:///a" }, trigger: "run" };
    for (const name of ["nb", "nb:foreign", "A1.b-c_d", "x".repeat(80)])
      expect(is(produceParams, { ...run, session: name }), name).toBe(true);
    for (const name of ["", ":nb", "-nb", "nb foreign", "x".repeat(81)])
      expect(is(produceParams, { ...run, session: name }), name).toBe(false);
    expect(checkRunInputs({ ...decl, session: true } as never, { session: "nb" })).toBeUndefined();
    expect(checkRunInputs(decl as never, { session: "nb" })).toMatch(/keeps no session/);
  });
});
