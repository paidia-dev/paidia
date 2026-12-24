/**
 * The model's own members as a site writes them (docs/plan.md D92, D117): `tsc` checks this file
 * (`lint`); nothing in it reaches a model at run time.
 */
import { describe, expectTypeOf, it } from "vitest";
import type { createPlayground, Model, PlaygroundModel } from "../facade.ts";
import type { createModel } from "./model.ts";
import type { ControlSnapshot } from "../controls/index.ts";
import type { EditorAdapter } from "../editor.ts";
import type { Note, SiblingFile } from "../../data/notes.ts";
import type { By, ConfigureOptions, open, VariantOption } from "../../kernel/index.ts";
import type { Arranged, OutputGroup } from "../../protocol/index.ts";
import type {
  HintsState,
  LanguageInfo,
  PlaygroundOptions,
  PlaygroundSnapshot,
  PlaygroundUpdate,
  StaticLines,
} from "./types.ts";

// A site's feature's keys in the snapshot, declared as a site does: on the package's entry.
declare module "@paidia/core" {
  interface FeatureSlices {
    "acme.counter": { n: number };
    // The site features of `model.test.ts` and `feature.test.ts`.
    "acme.length": { long: boolean; note: string };
    "acme.other": { n: number };
    "acme.grader": { score: number };
  }
}

describe("dependsOn", () => {
  it("lets a playground take a feature, as a bare model does", () => {
    const counter = (pg: PlaygroundModel) =>
      pg.use({ name: "acme.counter", install: () => ({ count: (): number => 1 }) }).count();
    expectTypeOf(counter).returns.toEqualTypeOf<number>();
    expectTypeOf<PlaygroundModel["use"]>().toEqualTypeOf<Model["use"]>();
  });

  it("takes a bare model from createModel() as well as a playground and an id", () => {
    type Earlier = NonNullable<PlaygroundOptions["dependsOn"]>[number];
    expectTypeOf<ReturnType<typeof createModel>>().toMatchTypeOf<Earlier>();
    expectTypeOf<PlaygroundModel>().toMatchTypeOf<Earlier>();
    expectTypeOf<string>().toMatchTypeOf<Earlier>();
    // The option, the model's property and the playground's agree.
    expectTypeOf<Model["dependsOn"][number]>().toEqualTypeOf<Earlier>();
    expectTypeOf<PlaygroundModel["dependsOn"][number]>().toEqualTypeOf<Earlier>();
  });
});

describe("update() (D220)", () => {
  it("takes every option but those that count once; `code` alone has a setter", () => {
    expectTypeOf<Exclude<keyof PlaygroundOptions, keyof PlaygroundUpdate>>().toEqualTypeOf<
      | "language"
      | "base"
      | "scope"
      | "remote"
      | "variant"
      | "id"
      | "cells"
      | "element"
      | "autorun"
      | "load"
      | "editorExtensions"
      | "features"
      | "code"
    >();
    const pg = {} as PlaygroundModel;
    pg.code = "x";
    // @ts-expect-error -- an option is changed with update()
    pg.prelude = "x";
    // @ts-expect-error -- an option is changed with update()
    pg.live = "all";
  });
});

describe("the variants a site lets run (D160)", () => {
  it("are one option, for a language, a playground and a connection; never of update()", () => {
    type Taken = VariantOption | undefined;
    type ByLanguage = NonNullable<ConfigureOptions["variants"]>;
    expectTypeOf<ByLanguage>().toEqualTypeOf<Record<string, VariantOption>>();
    expectTypeOf<PlaygroundOptions["variant"]>().toEqualTypeOf<Taken>();
    expectTypeOf<Parameters<typeof open>[1]["variant"]>().toEqualTypeOf<Taken>();
    expectTypeOf<PlaygroundUpdate>().not.toHaveProperty("variant");
  });
});

describe("the reader's settings and the time of a run (D191)", () => {
  it("are two switches of the page, never of a playground", () => {
    expectTypeOf<ConfigureOptions["rememberSettings"]>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<ConfigureOptions["showRunTime"]>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<PlaygroundOptions>().not.toHaveProperty("rememberSettings");
    expectTypeOf<PlaygroundOptions>().not.toHaveProperty("showRunTime");
  });
});

describe("wrapped lines (D170)", () => {
  it("are an option, live, and a key of the snapshot; an editor may have no choice", () => {
    expectTypeOf<PlaygroundOptions["wrap"]>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<PlaygroundUpdate["wrap"]>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<PlaygroundSnapshot["wrap"]>().toEqualTypeOf<boolean>();
    expectTypeOf<EditorAdapter["setWrap"]>().toEqualTypeOf<((wrap: boolean) => void) | undefined>();
  });
});

describe("a bare model's snapshot (D117)", () => {
  it("has a built-in feature's keys as optional, with or without use()", () => {
    expectTypeOf<Model["snapshot"]["diagnostics"]>().toEqualTypeOf<
      PlaygroundSnapshot["diagnostics"] | undefined
    >();
    const read = (model: Model) => model.select((s) => s.checked).get();
    expectTypeOf<ReturnType<typeof read>>().toEqualTypeOf<
      PlaygroundSnapshot["checked"] | undefined
    >();
    // The core's keys are always there.
    expectTypeOf<ReturnType<Model["getSnapshot"]>["code"]>().toEqualTypeOf<string>();
    // A playground's has them from the start, and is a bare model's.
    expectTypeOf<PlaygroundSnapshot>().toExtend<ReturnType<Model["getSnapshot"]>>();
  });
});

describe("a package's groups (D174)", () => {
  it("are read with its outputs and their parts, by a page and by a control", () => {
    expectTypeOf<LanguageInfo["groups"]>().toEqualTypeOf<readonly OutputGroup[]>();
    expectTypeOf<LanguageInfo>().toExtend<Arranged>();
    expectTypeOf<NonNullable<ControlSnapshot["language"]>>().toExtend<Arranged>();
  });
});

describe("a Reset that can be undone (D171)", () => {
  it("is a method of both, a key of the snapshot, and what a control reads", () => {
    type Undo = (options?: { by?: By }) => Promise<boolean>;
    expectTypeOf<Model["undoReset"]>().toEqualTypeOf<Undo>();
    expectTypeOf<PlaygroundModel["undoReset"]>().toEqualTypeOf<Model["undoReset"]>();
    expectTypeOf<Model["snapshot"]["canUndoReset"]>().toEqualTypeOf<boolean>();
    expectTypeOf<PlaygroundSnapshot["canUndoReset"]>().toEqualTypeOf<boolean>();
    expectTypeOf<ControlSnapshot["canUndoReset"]>().toEqualTypeOf<boolean>();
  });

  it("is apart from the editor's own steps, which an editor may have", () => {
    type History = { readonly undo: boolean; readonly redo: boolean } | undefined;
    expectTypeOf<Model["undo"]>().toEqualTypeOf<() => boolean>();
    expectTypeOf<PlaygroundModel["redo"]>().toEqualTypeOf<Model["undo"]>();
    expectTypeOf<Model["snapshot"]["history"]>().toEqualTypeOf<History>();
    expectTypeOf<Pick<EditorAdapter, "history">>().toMatchTypeOf<{ readonly history?: object }>();
  });
});

describe("an exercise's hints and solution (D172)", () => {
  it("are two live options, a key of the snapshot, and what a control reads", () => {
    expectTypeOf<PlaygroundOptions["hints"]>().toEqualTypeOf<readonly string[] | undefined>();
    expectTypeOf<PlaygroundOptions["solution"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<PlaygroundUpdate>().toHaveProperty("hints");
    expectTypeOf<PlaygroundUpdate>().toHaveProperty("solution");
    expectTypeOf<PlaygroundSnapshot["hints"]>().toEqualTypeOf<HintsState | undefined>();
    expectTypeOf<Model["snapshot"]["hints"]>().toEqualTypeOf<HintsState | undefined>();
    expectTypeOf<ControlSnapshot["hints"]>().toEqualTypeOf<HintsState | undefined>();
  });
});

describe("a script's playground (D152)", () => {
  it("names the site's features, its input text, its notes and how long the cursor rests", () => {
    const make = (create: typeof createPlayground) =>
      create({
        language: "toy",
        features: ["site.counter"],
        stdin: "1 2 3\n",
        followDelayMs: 250,
        notes: [],
        afterCode: "assert (f 1 = 2)",
        files: [{ name: "lib.ml", text: "let f x = x" }],
      });
    expectTypeOf(make).returns.toEqualTypeOf<PlaygroundModel>();
    expectTypeOf<PlaygroundOptions["features"]>().toEqualTypeOf<readonly string[] | undefined>();
  });

  it("takes notes and files of their published types, and nothing else", () => {
    expectTypeOf<PlaygroundOptions["notes"]>().toEqualTypeOf<readonly Note[] | undefined>();
    expectTypeOf<PlaygroundUpdate["notes"]>().toEqualTypeOf<readonly Note[] | undefined>();
    expectTypeOf<PlaygroundOptions["files"]>().toEqualTypeOf<readonly SiblingFile[] | undefined>();
    const wrong = (create: typeof createModel) =>
      // @ts-expect-error a note is a `Note`, not any value.
      create({ language: "toy", notes: [1] });
    expectTypeOf(wrong).toBeFunction();
  });

  it("hands the core the static code's lines on none; it makes the CodeLines (D152)", () => {
    const show = (pg: PlaygroundModel, host: HTMLElement, pre: HTMLElement) =>
      pg.attach(host, {
        defer: true,
        lines: { elements: () => [...pre.children] as HTMLElement[], onDraw: () => () => {} },
      });
    expectTypeOf(show).returns.toEqualTypeOf<Promise<void>>();
    expectTypeOf<NonNullable<Parameters<PlaygroundModel["attach"]>[1]>["lines"]>().toEqualTypeOf<
      StaticLines | undefined
    >();
    // A bare model takes them as the playground does.
    expectTypeOf<Parameters<Model["attach"]>[1]>().toEqualTypeOf<
      Parameters<PlaygroundModel["attach"]>[1]
    >();
    // A site's own editor supplies none: the core makes them from its own field.
    expectTypeOf<EditorAdapter>().not.toHaveProperty("lines");
  });

  it("a model lives as long as the block of `using` (this project's `lib` names no Symbol.dispose)", () => {
    const code = (create: typeof createModel) => {
      using model = create({ language: "toy" });
      return model.code;
    };
    expectTypeOf(code).returns.toBeString();
  });

  it("types a site feature's keys under its name, and no other name", () => {
    const read = (snapshot: PlaygroundSnapshot) => {
      expectTypeOf(snapshot.ext?.["acme.counter"]?.n).toEqualTypeOf<number | undefined>();
      // @ts-expect-error no feature declares these keys.
      void snapshot.ext?.["acme.unknown"];
    };
    expectTypeOf(read).toBeFunction();
  });
});
