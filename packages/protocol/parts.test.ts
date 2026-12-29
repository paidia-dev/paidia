// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, expectTypeOf, it } from "vitest";
import { toyManifest } from "./fixtures.ts";
import { type Manifest, manifestSchema, type OutputGroup, readManifest } from "./manifest.ts";
import { applyItems } from "./items.ts";
import type { Item, OutputDecl, OutputPart, Stream } from "./outputs.ts";
import {
  arrange,
  defaultTabs,
  nameOf,
  namesIn,
  partItems,
  type Shown,
  tabsOf,
  titlesOf,
} from "./parts.ts";
import { arrangementProblem } from "./parts-check.ts";
import { formatIssues, validate } from "./schema.ts";

const ANSI = "text/x-ansi";
const DIAGNOSTICS = "application/vnd.playground.diagnostics+json";

const run: OutputDecl = {
  id: "run",
  title: "Output",
  triggers: ["run"],
  kinds: [ANSI, DIAGNOSTICS, "image/svg+xml"],
  parts: [
    { id: "stdout", title: "Output", kinds: [ANSI], stream: "stdout" },
    { id: "errors", title: "Errors", kinds: [ANSI, DIAGNOSTICS], stream: "stderr" },
    { id: "figures", title: "Figures", kinds: ["image/svg+xml"] },
  ],
};
const tree: OutputDecl = { id: "tree", title: "Tree", triggers: ["change"], kinds: ["text/plain"] };
const steps: OutputDecl = { ...tree, id: "steps", title: "Steps" };
const both: OutputGroup = { id: "both", title: "Both", shows: ["steps", "run"] };

/** The toy's manifest with these outputs and groups. */
const manifest = (outputs: OutputDecl[], groups?: OutputGroup[]): Manifest => ({
  ...(toyManifest() as Manifest),
  outputs,
  ...(groups ? { groups } : {}),
});

describe("parts and groups of outputs (D174)", () => {
  it("are optional declarations, whose names a page's code reads as they are", () => {
    expectTypeOf<OutputDecl["parts"]>().toEqualTypeOf<OutputPart[] | undefined>();
    expectTypeOf<OutputPart["stream"]>().toEqualTypeOf<Stream | undefined>();
    expectTypeOf<Manifest["groups"]>().toEqualTypeOf<OutputGroup[] | undefined>();
    expectTypeOf(arrange).returns.toEqualTypeOf<{
      readonly shown: readonly Shown[];
      readonly unknown: readonly string[];
    }>();
    // What a page has of a package: its language's outputs, or the whole manifest.
    expectTypeOf(arrange).toBeCallableWith({ outputs: [run] }, ["run.figures"]);
    expectTypeOf(arrange).toBeCallableWith(manifest([run], [both]), ["both"]);
    const result = validate(manifestSchema, manifest([run, tree, steps], [both]));
    expect(result.ok ? "ok" : formatIssues(result.issues)).toBe("ok");
  });

  it("read a name as an output, parts of one in the run's order, or a group; and say what is unknown", () => {
    const declared = manifest([run, tree, steps], [both]);
    const names = (...given: string[]) => arrange(declared, given).shown.map(nameOf);
    expect(names("run.errors", "tree", "run.stdout")).toEqual(["run.errors run.stdout", "tree"]);
    // Named whole anywhere, an output is whole; a group stands for what it shows.
    expect(names("run.figures", "both")).toEqual(["run", "steps"]);
    expect(arrange(declared, ["runs", "run.nope", "run.stdout.x", "tree.run"])).toEqual({
      shown: [],
      unknown: ["runs", "run.nope", "run.stdout.x", "tree.run"],
    });
  });

  /** An output with a sound, and the part that shows its wave. */
  const wave: OutputPart = { id: "wave", title: "Wave", kinds: ["audio/wav"], view: "wave" };
  const sound: OutputDecl = { ...tree, id: "sound", kinds: ["audio/wav", ANSI], parts: [wave] };
  const heard = (...shows: string[]) =>
    manifest([tree, sound, steps], [{ id: "heard", title: "Heard", shows }]);

  it("with a view, a part is shown beside the output it is of, not taken into it (D269)", () => {
    const declared = manifest([sound, tree]);
    const names = (...given: string[]) => arrange(declared, given).shown.map(nameOf);
    expect(names("sound", "sound.wave")).toEqual(["sound", "sound.wave"]);
    expect(names("sound.wave", "tree", "sound", "sound.wave")).toEqual([
      "sound.wave",
      "tree",
      "sound",
    ]);
    const items: Item[] = [
      say("stdout", "a"),
      { kind: "audio/wav", data: { base64: "", alt: "" } },
    ];
    const [whole, view] = arrange(declared, ["sound", "sound.wave"]).shown as [Shown, Shown];
    expect([whole.view, view.view]).toEqual([undefined, "wave"]);
    expect(whole.items(items)).toBe(items);
    // The same data, by which its views know that they show one sound.
    expect(view.items(items)[0]?.data).toBe(items[1]?.data);
  });

  it("with a view, a part is in a group too, and its output keeps its tab unless the group shows it whole", () => {
    const both = heard("sound", "sound.wave");
    expect(arrangementProblem(both)).toBeUndefined();
    expect(arrange(both, ["heard"]).shown.map(nameOf)).toEqual(["sound", "sound.wave"]);
    expect(defaultTabs(both)).toEqual(["tree", "heard", "steps"]);
    const wave = heard("steps", "sound.wave");
    expect(defaultTabs(wave)).toEqual(["tree", "heard", "sound"]);
    expect(tabsOf(wave, ["heard", "sound"]).map((tab) => tab.id)).toEqual(["heard", "sound"]);
    // Alone it is a tab of its own, before its output's.
    const alone = heard("sound.wave");
    expect(arrangementProblem(alone)).toBeUndefined();
    expect(defaultTabs(alone)).toEqual(["tree", "heard", "sound", "steps"]);
    expect(arrange(alone, ["heard"]).shown).toMatchObject([{ output: "sound", view: "wave" }]);
  });

  const say = (stream: Stream, text: string): Item => ({
    kind: ANSI,
    data: { stream, text },
    id: text,
  });

  it("take the items of their kinds and stream, in order", () => {
    const items: Item[] = [
      say("stdout", "a"),
      say("stderr", "b"),
      { kind: "image/svg+xml", data: "<svg/>" },
      { kind: DIAGNOSTICS, data: [] },
      say("stdout", "c"),
    ];
    const taken = (...names: string[]) =>
      arrange({ outputs: [run] }, names)
        .shown.flatMap((one) => one.items(items))
        .map((item) => items.indexOf(item));
    expect(taken("run.stdout")).toEqual([0, 4]);
    expect(taken("run.figures", "run.errors")).toEqual([1, 2, 3]);
    expect(taken("run.stdout", "run.errors", "run.figures")).toEqual([0, 1, 2, 3, 4]);
    expect(partItems(undefined, items)).toBe(items);
  });

  it("read the items they take as an output's own are read: next to each other, ops applied", () => {
    const parts = run.parts?.slice(0, 1);
    const [a, b, c] = ["stdout", "stderr", "stdout"].map((stream, i): Item => {
      const { id: _, ...prints } = say(stream as Stream, `${i}`);
      return prints;
    }) as [Item, Item, Item];
    expect(partItems(parts, [a, b, c])).toEqual(applyItems([], [a, c]));
    const gone: Item = { ...say("stdout", "x"), op: "clear" };
    expect(partItems(parts, [say("stdout", "x"), b, gone])).toEqual([]);
  });

  it("read an output that grows as they would read it whole, and keep what was there", () => {
    const [one] = arrange({ outputs: [run] }, ["run.stdout"]).shown as [Shown];
    const print = (stream: Stream, text: string): Item => ({ kind: ANSI, data: { stream, text } });
    const figure: Item = { kind: "image/svg+xml", data: "<svg/>", id: "f" };
    // A text at the end grows, what stands between two texts comes and goes, a run starts over.
    const lists: Item[][] = [
      [print("stdout", "a")],
      [print("stdout", "ab")],
      [print("stdout", "ab"), say("stdout", "tagged")],
      [print("stdout", "ab"), say("stdout", "tagged"), print("stderr", "no")],
      [print("stdout", "ab"), say("stdout", "tagged"), print("stderr", "no"), print("stdout", "c")],
      [print("stdout", "ab"), figure, print("stdout", "c")],
      [print("stdout", "ab"), figure],
      [print("stdout", "ab")],
      [],
      [print("stderr", "again"), print("stdout", "again")],
    ];
    // As the model gives them: an item that did not change is the same one.
    const seen = new Map<string, Item>();
    for (const list of lists) {
      const all = list.map((item) => {
        const key = JSON.stringify(item);
        seen.set(key, seen.get(key) ?? item);
        return seen.get(key) as Item;
      });
      expect(one.items(all)).toEqual(partItems(run.parts?.slice(0, 1), all));
      expect(one.items(all)).toBe(one.items(all));
    }
  });

  it("make the tabs: a group in place of the outputs it shows, at the first one's place", () => {
    expect(defaultTabs({ outputs: [run, tree, steps] })).toEqual(["run", "tree", "steps"]);
    expect(defaultTabs(manifest([run, tree, steps], [both]))).toEqual(["both", "tree"]);
    const late = { ...both, shows: ["steps", "tree"] };
    expect(defaultTabs(manifest([run, tree, steps], [late]))).toEqual(["run", "both"]);
    // Names a page gives pick among the declared ones, in the package's order; any other is nothing.
    const wanted = ["tree", "run.figures", "both", "run.nope", "constructor", "__proto__"];
    expect(tabsOf(manifest([run, tree, steps], [both]), wanted)).toEqual([
      { id: "both", title: "Both" },
      { id: "run.figures", title: "Figures" },
      { id: "tree", title: "Tree" },
    ]);
  });

  it("title what names stand for, in the names' order", () => {
    const declared = manifest([run, tree, steps], [both]);
    expect(titlesOf(declared, namesIn(" both  run.figures nope tree "))).toEqual([
      "Both",
      "Figures",
      "Tree",
    ]);
  });

  it("are left out by a host that cannot read them, and the rest of the package is shown", () => {
    const [stdout, errors, figures] = run.parts as [OutputPart, OutputPart, OutputPart];
    const later = {
      ...manifest(
        [
          { ...run, parts: [stdout, { ...errors, stream: "log" }, { ...figures, name: "x" }] },
          { ...run, id: "again", parts: run.parts },
          tree,
        ] as OutputDecl[],
        [
          { ...both, shows: ["run.stdout.first", "tree"] },
          { ...both, id: "open", shows: ["run", "tree"], collapsed: true } as OutputGroup,
          { ...both, id: "one", shows: ["run"] },
          // An output keeps its name, as on a host that knows no groups.
          { ...both, id: "tree", shows: ["run", "again"] },
          { ...both, id: "last", shows: ["run", "tree"] },
        ],
      ),
    };
    const read = readManifest(later);
    if (!read.ok) throw new Error(formatIssues(read.issues));
    const known = (...names: string[]) =>
      names.filter((name) => arrange(read.value, [name]).unknown.length === 0);
    expect(known("run", "run.stdout", "run.errors", "run.figures")).toEqual(["run", "run.stdout"]);
    expect(known("both", "open", "one", "last")).toEqual(["one", "last"]);
    expect(arrange(read.value, ["tree"]).shown.map(nameOf)).toEqual(["tree"]);
    // Its author hears of each, by its place.
    const written = validate(manifestSchema, later);
    const issues = written.ok ? "" : formatIssues(written.issues);
    for (const place of [
      "outputs[0].parts[1].stream: expected one of",
      "outputs[0].parts[2].name: unexpected key",
      "groups[0].shows[0]: does not match",
      "groups[1].collapsed: unexpected key",
    ])
      expect(issues).toContain(place);
  });

  it("are refused in a package when a part cannot fill, items are lost or doubled, or a name is wrong", () => {
    const [stdout, errors, figures] = run.parts as [OutputPart, OutputPart, OutputPart];
    const parts = (...list: OutputPart[]) =>
      arrangementProblem(manifest([{ ...run, parts: list }]));
    expect(parts(stdout, errors, figures)).toBeUndefined();
    expect(parts(stdout, errors, { ...figures, kinds: ["text/html"] })).toContain("no item fills");
    expect(parts(stdout, errors, { ...figures, stream: "stderr" })).toContain("names a stream");
    expect(parts(stdout, errors)).toContain("no part of output run takes image/svg+xml");
    expect(parts({ ...stdout, kinds: [ANSI] }, figures)).toContain(`takes ${ANSI} (stderr)`);
    const { stream: _, ...all } = stdout;
    expect(parts(all, errors, figures)).toContain("run.stdout and run.errors both take");
    expect(parts(stdout, { ...errors, id: "stdout" })).toContain("share the id stdout");

    // A view is a second look at items, so it takes none from the other parts.
    const whole = { ...figures, kinds: ["image/svg+xml", "audio/wav"] } as OutputPart;
    const tune = (...list: OutputPart[]) =>
      arrangementProblem(manifest([{ ...run, kinds: [...run.kinds, "audio/wav"], parts: list }]));
    expect(tune(wave)).toBeUndefined();
    expect(tune(stdout, errors, whole, wave)).toBeUndefined();
    expect(tune(stdout, errors, figures, wave)).toContain("no part of output run takes audio/wav");
    // It draws one of its kinds at least, and what it does not draw is drawn as usual.
    expect(tune({ ...wave, kinds: ["audio/wav", ANSI] })).toBeUndefined();
    expect(tune({ ...wave, kinds: [ANSI] })).toContain("wave, which draws none of its kinds");
    expect(parts(wave)).toContain("no item fills");

    const group = (changes: Partial<OutputGroup>) =>
      arrangementProblem(manifest([run, tree, steps], [{ ...both, ...changes }]));
    expect(group({})).toBeUndefined();
    expect(group({ id: "tree" })).toContain("has the name of an output");
    expect(group({ shows: ["run"] })).toContain("fewer than two");
    expect(group({ shows: ["run.figures"] })).toContain("a part without a view");
    expect(group({ shows: ["run", "nope"] })).toContain("shows nope");
    expect(group({ shows: ["tree", "run.nope"] })).toContain("shows run.nope");
    expect(group({ shows: ["tree", "run.figures"] })).toContain("a part without a view");
    // A page draws the input fields of one output of a tab.
    const asks = { ...tree, takes: ["stdin"] } as OutputDecl;
    const fields = (first: OutputDecl) =>
      arrangementProblem(manifest([first, asks], [{ ...both, shows: ["run", "tree"] }]));
    expect(fields(run)).toBeUndefined();
    expect(fields({ ...run, takes: ["argv"] })).toContain("two outputs with input fields");
    // One that it shows twice has them once.
    const twice = { ...both, shows: ["sound", "sound.wave"] };
    expect(arrangementProblem(manifest([{ ...sound, takes: ["stdin"] }], [twice]))).toBeUndefined();
  });
});
