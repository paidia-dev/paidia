/**
 * The `notes` feature (docs/plan.md D96) as a page drives it, over the echo fixture's worker under
 * Node (`node-rig.ts`): what it adds to the document a run and the language server read, which
 * notes it keeps for which code, and the hover asked again.
 */
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { Note, SiblingFile } from "../../data/notes.ts";
import { applyTextChanges } from "../changes.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import type { Model } from "../facade.ts";
import { createModel } from "../model/model.ts";
import type { CodeChange } from "../model/feature.ts";
import type { PlaygroundOptions } from "../model/types.ts";
import { lsp } from "./lsp.ts";
import { echoLanguage } from "./node-rig.ts";
import type { NotesKeys } from "../model/types.ts";
import { notes, SETTLE_MS } from "./notes.ts";
import { FEATURES } from "./table.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

let scopes = 0;
function echoModel(options: Omit<PlaygroundOptions, "language">): Model {
  const scope = `notes-${++scopes}`;
  const language = echoLanguage();
  fakes.set(
    scope,
    fakeRegistry(() => language),
  );
  const model = createModel({ ...options, language: "echo", scope });
  models.push(model);
  return model;
}

/**
 * An editor of the site's own: it holds the text, takes the model's, and `type` is the reader's
 * typing. A local change (Format's, `applyChanges(…, { provenance: "reader" })`) it reports as `plain`
 * does: the changes, then the text.
 */
function siteEditor() {
  let text = "";
  let options: EditorOptions | undefined;
  const nothing = () => {};
  const editor: EditorAdapter = {
    setReadOnly: nothing,
    applyRemote: (changes) => {
      text = applyTextChanges(text, changes);
      options?.onChange?.({ text, remote: true });
    },
    applyLocal: (changes) => {
      text = applyTextChanges(text, changes);
      options?.onLocalChange?.({ changes: [...changes], text, typed: false });
      options?.onChange?.({ text, remote: false });
    },
    selection: () => ({ from: 0, to: 0 }),
    setText: (next) => {
      text = next;
    },
    text: () => text,
    insert: () => false,
    focus: nothing,
    destroy: nothing,
  };
  return {
    make(given: EditorOptions): EditorAdapter {
      options = given;
      text = given.doc;
      return editor;
    },
    /** The reader's edits, each on the text after the one before, in one update of the editor. */
    typeAll(edits: readonly { from: number; to?: number; insert: string }[]): void {
      for (const { from, to = from, insert } of edits) {
        text = text.slice(0, from) + insert + text.slice(to);
        options?.onLocalChange?.({ changes: [{ from, to, insert }], text, typed: true });
      }
      options?.onChange?.({ text, remote: false });
    },
    /** The reader replaces `from` to `to` with `insert`. */
    type(from: number, insert: string, to = from): void {
      text = text.slice(0, from) + insert + text.slice(to);
      options?.onLocalChange?.({ changes: [{ from, to, insert }], text, typed: true });
      options?.onChange?.({ text, remote: false });
    },
  };
}

const at = (line: number, character: number) => ({ line, character });
const hover = (line: number, character: number, text?: string): Note => ({
  kind: "hover",
  range: { start: at(line, character), end: at(line, character) },
  ...(text === undefined ? {} : { text }),
});
const hidden = (from: number, to: number): Note => ({
  kind: "hidden",
  range: { start: at(from, 0), end: at(to, 0) },
});

describe("the notes feature (D96)", () => {
  it("is loaded for a playground with notes, text after the code or files, and not for an empty list", () => {
    const when = FEATURES.find((row) => row.name === "notes")?.when.option;
    const options = (more: Partial<PlaygroundOptions>) =>
      Object.freeze({ language: "toy", ...more });
    const note = { kind: "note", range: {} } as never;
    expect(when?.(options({ notes: [note] }))).toBe(true);
    expect(when?.(options({ afterCode: "tail" }))).toBe(true);
    expect(when?.(options({ files: [{ name: "a", text: "" }] }))).toBe(true);
    expect(when?.(options({ notes: [] }))).toBe(false);
  });

  it("sends a worker that names files each file and the text after the code, with the page's provenance", async () => {
    const model = echoModel({
      code: "abc",
      afterCode: "tail",
      // One line break, whoever wrote it (D38).
      files: [{ name: "lib.echo", text: "lib\r\n" }],
    });
    model.use(notes);
    const done = await model.run("run");
    const text = JSON.stringify(done.outputs["run"]?.items);
    expect(text).toContain("abc\\ntail");
    expect(text).toContain("[file lib.echo: 4]");
    expect(text).toContain("[after: 6]");
    expect((model.snapshot as NotesKeys).files).toEqual([{ name: "lib.echo", text: "lib\n" }]);
    // The page's own text: the document is not foreign, as a part that says nothing would make it.
    expect(model.foreign).toBe(false);
    model.use({
      name: "acme.file",
      install: (host) =>
        void host.document.contribute(() => ({ files: [{ name: "x", text: "" }] })),
    });
    expect(model.foreign).toBe(true);
  }, 30000);

  it("refuses a run with files of which one has no file's name or two clash, and shows those that fit (D179)", async () => {
    const model = echoModel({ code: "abc" });
    model.use(notes);
    const lib = { name: "lib.echo", text: "lib" };
    for (const [name, said] of [
      ["../up.echo", 'no relative path of a file: "../up.echo"'],
      ["lib/", 'no relative path of a file: "lib/"'],
      ["lib.echo", '"lib.echo" is there twice'],
      ["./lib.echo", '"lib.echo" and "./lib.echo" are the same file'],
      ["lib.echo/x", '"lib.echo" is a file and the directory of "lib.echo/x"'],
    ] as const) {
      model.update({ files: [lib, { name, text: "again" }] });
      expect((await model.run("run")).outputs["run"]?.error, name).toEqual({
        code: "protocol",
        message: expect.stringContaining(said),
      });
      expect((model.snapshot as NotesKeys).files, name).toEqual([lib]);
    }
  }, 30000);

  it("follows the options, and sends no files from a list their schema refuses", async () => {
    expectTypeOf<NotesKeys["files"]>().toEqualTypeOf<
      readonly Readonly<SiblingFile>[] | undefined
    >();
    const model = echoModel({ code: "abc", afterCode: "tail" });
    model.use(notes);
    const run = async () => JSON.stringify((await model.run("run")).outputs["run"]?.items);
    expect(model.code).toBe("abc");
    expect(await run()).toContain("abc\\ntail");
    expect((model.snapshot as NotesKeys).files).toEqual([]);
    model.update({ afterCode: "other", files: [{ name: "lib.echo", text: "lib" }] });
    expect(await run()).toContain("abc\\nother");
    expect(await run()).toContain("[file lib.echo: 3]");
    // The snapshot holds the files a run sends, for a view to draw (D164).
    expect((model.snapshot as NotesKeys).files).toEqual([{ name: "lib.echo", text: "lib" }]);
    // A list with one file that is not one (a name that is no text) is no files.
    model.update({
      files: [{ name: "lib.echo", text: "lib" }, { name: 1 }] as unknown as {
        name: string;
        text: string;
      }[],
    });
    expect(await run()).not.toContain("[file");
    expect((model.snapshot as NotesKeys).files).toEqual([]);
    model.update({ afterCode: undefined, files: undefined });
    expect(await run()).not.toContain("other");
  }, 30000);

  it("keeps the suffix in the text the language server has", async () => {
    const model = echoModel({ code: "abc", notes: [], afterCode: "tail" });
    model.use(notes);
    const server = model.use(lsp);
    await model.activate();
    await vi.waitFor(() => expect(model.snapshot.state.server).toBe("ready"), { timeout: 10000 });
    // The echo package says how long its document is: "abc", a line break, "tail", a line break.
    expect((await server.hover(1))?.text).toContain("9 characters");
    model.loadText("abcd");
    expect((await server.hover(1))?.text).toContain("10 characters");
  }, 30000);

  it("keeps the page's notes where the reader's edits move them, none for another program, back on reset", async () => {
    const page = siteEditor();
    const model = echoModel({
      code: "one\ntwo\nh\nend",
      notes: [hover(1, 1, "built"), hidden(2, 3), { kind: "expect", range: hidden(0, 0).range }],
    });
    const api = model.use(notes);
    await model.attach({} as HTMLElement, { editor: page.make });
    expect(api.list()).toEqual([
      { kind: "hover", range: { start: at(1, 1), end: at(1, 1) }, text: "built" },
      { kind: "hidden", range: { start: at(2, 0), end: at(2, 1) } },
    ]);
    page.type(0, "zero\n");
    expect(api.list().map((n) => n.range.start)).toEqual([at(2, 1), at(3, 0)]);
    // An edit made for the reader (a server's Format, the site's for them) moves them too (D157).
    model.applyChanges([{ from: 0, to: 0, insert: "\n" }], { provenance: "reader" });
    expect(api.list().map((n) => n.range.start)).toEqual([at(3, 1), at(4, 0)]);
    // Another program: the notes are the page's code's.
    model.loadText("theirs", { provenance: "foreign" });
    expect(api.list()).toEqual([]);
    await model.reset();
    expect(api.list().map((n) => n.range.start)).toEqual([at(1, 1), at(2, 0)]);
    // Notes the schema refuses are none.
    // @ts-expect-error a script without types may give any value.
    model.update({ notes: [{ kind: "hover", range: "nowhere" }] });
    expect(api.list()).toEqual([]);
  }, 30000);

  it("numbers an author's notes once, moves them by a collaborator's edits too, and keeps those of a fixed part (D206)", async () => {
    const said = (line: number, length: number, text: string, part?: "prelude"): Note => ({
      kind: "note",
      range: { start: at(line, 0), end: at(line, length) },
      text,
      ...(part ? { part } : {}),
    });
    const page = siteEditor();
    const model = echoModel({
      code: "one\ntwo\nthree",
      prelude: "given",
      shown: ["prelude"],
      notes: [said(2, 0, "C"), said(0, 3, "A"), said(0, 5, "P", "prelude"), said(1, 3, "B")],
    });
    const api = model.use(notes);
    await model.attach({} as HTMLElement, { editor: page.make });
    const lines = () => api.list().map((n) => `${n.text}${n.part ?? ""}@${n.range.start.line}`);
    await vi.waitFor(() => expect(model.snapshot.fixed.prelude).toBeDefined());
    expect(lines()).toEqual(["C@2", "A@0", "B@1", "Pprelude@0"]);
    // Another writer's line above, then the text of a line taken out: its note goes, no other.
    model.applyChanges([{ from: 0, to: 0, insert: "zero\n" }]);
    expect(model.foreign).toBe(true);
    expect(lines()).toEqual(["C@3", "A@1", "B@2", "Pprelude@0"]);
    model.applyChanges([{ from: 5, to: 8, insert: "" }]);
    expect(lines()).toEqual(["C@3", "B@2", "Pprelude@0"]);
    // A line written anew keeps its note, as the editor keeps it.
    model.applyChanges([{ from: 6, to: 9, insert: "2" }]);
    expect(lines()).toEqual(["C@3", "B@2", "Pprelude@0"]);
    // All of the text replaced is another program; the part is the page's still.
    model.applyChanges([{ from: 0, to: model.code.length, insert: "one\ntwo" }]);
    expect(lines()).toEqual(["Pprelude@0"]);
    await model.reset();
    expect(lines()).toEqual(["C@2", "A@0", "B@1", "Pprelude@0"]);
  }, 30000);

  it("keeps the notes of a page's text with other line breaks, in an editor that has one kind", async () => {
    const page = siteEditor();
    const model = echoModel({
      code: "one\r\ntwo\r\nh\r\nend",
      notes: [hover(1, 1, "built"), hidden(2, 3)],
    });
    const api = model.use(notes);
    // As CodeMirror and a `<textarea>` do with any text.
    const make = (o: EditorOptions) => page.make({ ...o, doc: o.doc.replace(/\r\n?/g, "\n") });
    await model.attach({} as HTMLElement, { editor: make });
    expect(api.list().map((n) => n.range.start)).toEqual([at(1, 1), at(2, 0)]);
  });

  it("moves by every edit of one update of the editor, which the code's change carries as one set", async () => {
    const page = siteEditor();
    const model = echoModel({
      code: "one\ntwo\nh\nend",
      notes: [hover(1, 1, "built"), hidden(2, 3)],
    });
    const api = model.use(notes);
    const heard: CodeChange[] = [];
    model.use({
      name: "acme.listen",
      install: (host) => host.document.onCode((c) => heard.push(c)),
    });
    await model.attach({} as HTMLElement, { editor: page.make });
    const before = model.snapshot.code;
    // A line typed above, then a letter at the start of the hover's line: two edits, one update.
    page.typeAll([
      { from: 0, insert: "zero\n" },
      { from: 9, insert: "x" },
    ]);
    expect(heard).toHaveLength(1);
    const [change] = heard;
    expect(change?.changes).toBeDefined();
    expect(applyTextChanges(before, change?.changes ?? [])).toBe(change?.code);
    expect(change?.code).toBe("zero\none\nxtwo\nh\nend");
    expect(api.list().map((n) => n.range.start)).toEqual([at(2, 2), at(3, 0)]);
  }, 30000);

  it("shows a hidden span again once the reader's edit reaches it, its line breaks too", async () => {
    // "one\n" is 0 to 4, the hidden "h" 4 to 5, "end" 6 to 9.
    const spans = async (edit: (page: ReturnType<typeof siteEditor>) => void) => {
      const page = siteEditor();
      const model = echoModel({ code: "one\nh\nend", notes: [hidden(1, 2), hover(2, 1, "e")] });
      const api = model.use(notes);
      await model.attach({} as HTMLElement, { editor: page.make });
      edit(page);
      return api.list().map((n) => `${n.kind}@${n.range.start.line}`);
    };
    // Away from it, or before the line break above it: the span stays, moved with its line.
    expect(await spans((p) => p.type(7, "x"))).toEqual(["hidden@1", "hover@2"]);
    expect(await spans((p) => p.type(0, "zero\n"))).toEqual(["hidden@2", "hover@3"]);
    expect(await spans((p) => p.type(3, "s"))).toEqual(["hidden@1", "hover@2"]);
    // A line break typed before the one above it, as the editor made the change: a diff of the
    // two texts would place it at the span's start.
    expect(await spans((p) => p.type(3, "\n"))).toEqual(["hidden@2", "hover@3"]);
    // In it, at its end, over its line break, or over it from above: shown.
    expect(await spans((p) => p.type(4, "x"))).toEqual(["hover@2"]);
    expect(await spans((p) => p.type(5, "x"))).toEqual(["hover@2"]);
    expect(await spans((p) => p.type(5, "", 6))).toEqual(["hover@1"]);
    expect(await spans((p) => p.type(2, "", 4))).toEqual(["hover@1"]);
    expect(await spans((p) => p.type(7, "", 8))).toEqual(["hidden@1", "hover@2"]);
  });

  it("keeps no hidden span that is not whole lines of its own", () => {
    const model = echoModel({
      code: "abc\ndef",
      notes: [
        { kind: "hidden", range: { start: at(0, 1), end: at(1, 0) } },
        { kind: "hidden", range: { start: at(1, 0), end: at(1, 2) } },
      ],
    });
    expect(model.use(notes).list()).toEqual([]);
  });

  it("asks the server again for a hover note when it turns ready and once the reader stops typing", async () => {
    const page = siteEditor();
    const model = echoModel({ code: "abc", notes: [hover(0, 1, "built")] });
    const api = model.use(notes);
    model.use(lsp);
    await model.attach({} as HTMLElement, { editor: page.make });
    await model.activate();
    await vi.waitFor(() => expect(api.list()[0]?.text).toBe("echo: 3 characters"), {
      timeout: 10000,
    });
    page.type(3, "de");
    // Not while the reader types.
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS / 2));
    expect(api.list()[0]?.text).toBe("echo: 3 characters");
    await vi.waitFor(() => expect(api.list()[0]?.text).toBe("echo: 5 characters"), {
      timeout: 10000,
    });
  }, 30000);
});
