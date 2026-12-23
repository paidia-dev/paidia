import { describe, expect, expectTypeOf, it } from "vitest";
import type * as define from "../element/define.ts";
import type * as element from "../element/index.ts";
import { METHOD } from "../protocol/index.ts";
import { FEATURES } from "./features/table.ts";
import * as core from "./index.ts";

/**
 * `@paidia/core`'s export list (D69, D137). The core's port is no export: no function that makes
 * a feature the core's own, and not its type. A built-in feature exported here is the core's own
 * object, so a site that bundles it and calls `use()` installs the same feature.
 */
const CORE_EXPORTS = [
  "METHOD",
  "PlaygroundError",
  "addStyleSheet",
  "argvFeature",
  "autorunFeature",
  "browserStorage",
  "canvasFeature",
  "cellsFeature",
  "checksFeature",
  "configure",
  "createModel",
  "createPlayground",
  "decodeProgram",
  "defaultBase",
  "degradationsFeature",
  "diagnoseSandbox",
  "diffFeature",
  "encodeProgram",
  "examplesFeature",
  "followFeature",
  "hintsFeature",
  "httpStorage",
  "inputFeature",
  "inputLiveFeature",
  "lspFeature",
  "marksFeature",
  "noStorage",
  "notesFeature",
  "packageIndex",
  "preloadFeature",
  "remoteFeature",
  "sessionFeature",
  "setDefaultStyles",
  "shareFeature",
  "splitArgv",
  "stepsFeature",
  "storageFeature",
  "webStorage",
];

describe("@paidia/core's entry (D137)", () => {
  it("exports exactly its list, nothing of the core's port among it", () => {
    expect(Object.keys(core).sort()).toEqual(CORE_EXPORTS);
    expect(Object.keys(core).filter((name) => /^(core|isCore)/.test(name))).toEqual([]);
    // @ts-expect-error: the core's port is not a type of the entry.
    const port: core.CorePort | undefined = undefined;
    // @ts-expect-error: nor is what a feature of the core's own is.
    const made: core.CoreFeature | undefined = undefined;
    expect([port, made]).toEqual([undefined, undefined]);
  });
});

describe("the rows of METHOD", () => {
  it("are the kernel's own objects, typed widely: the kernel finds a site's row by identity (D159)", () => {
    expect(core.METHOD).toBe(METHOD);
  });
});

describe("the core's features", () => {
  it("are each exported as `<name>Feature`, the table's own object, so `use()` installs any of them", async () => {
    const exported = new Map(
      Object.entries(core).flatMap(([key, value]) =>
        key.endsWith("Feature") ? [[(value as { name: string }).name, value]] : [],
      ),
    );
    expect([...exported.keys()].sort()).toEqual(FEATURES.map((row) => row.name).sort());
    for (const row of FEATURES) expect(exported.get(row.name)).toBe(await row.load());
  });
});

describe("the types a public function takes or a callback receives are exported by name", () => {
  it("configure() takes `ConfigureOptions` from each entry that exports it, and the types it names", () => {
    type Options = Parameters<typeof core.configure>[0];
    expectTypeOf<Options>().toEqualTypeOf<core.ConfigureOptions>();
    expectTypeOf<Parameters<typeof element.configure>[0]>().toEqualTypeOf<core.ConfigureOptions>();
    expectTypeOf<Parameters<typeof define.configure>[0]>().toEqualTypeOf<core.ConfigureOptions>();
    expectTypeOf<element.ConfigureOptions>().toEqualTypeOf<core.ConfigureOptions>();
    expectTypeOf<define.ConfigureOptions>().toEqualTypeOf<core.ConfigureOptions>();
    expectTypeOf<NonNullable<Options["sandbox"]>>().toEqualTypeOf<core.SandboxOptions>();
    expectTypeOf<NonNullable<Options["defaults"]>>().toEqualTypeOf<core.Defaults>();
    expectTypeOf<NonNullable<Options["remote"]>>().toEqualTypeOf<core.RemoteConfig>();
    expectTypeOf<Exclude<Options["frames"], undefined>>().toEqualTypeOf<core.FramesOption>();
    expectTypeOf<NonNullable<Options["frameDocument"]>>().toEqualTypeOf<core.FrameDocument>();
    expectTypeOf<Parameters<core.FrameDocument>[0]>().toEqualTypeOf<core.FrameKind>();
    expectTypeOf<Parameters<core.Handler<1, 2>>[1]>().toEqualTypeOf<core.HandlerContext>();
    expectTypeOf<
      NonNullable<Options["editorExtensions"]>
    >().toEqualTypeOf<core.EditorExtensionsSource>();
    expectTypeOf<
      NonNullable<Options["features"]>[string]
    >().toEqualTypeOf<core.SiteFeatureOptions>();
    expectTypeOf<
      Parameters<NonNullable<NonNullable<core.SiteFeatureOptions["when"]>["option"]>>[0]
    >().toEqualTypeOf<core.FeatureDeclarations>();
    expectTypeOf<core.Source>().toMatchTypeOf<{ base: string }>();
  });

  it("a feature's `serve` callback and the language-server and storage calls name their types", () => {
    type Serve = core.FeatureHost["run"]["serve"];
    expectTypeOf<Parameters<Serve>[0]>().toMatchTypeOf<core.RunRequest<unknown, unknown>>();
    expectTypeOf<Parameters<Parameters<Serve>[1]>[1]>().toEqualTypeOf<core.RunServeContext>();
    expectTypeOf<Parameters<core.LspApi["applyCodeAction"]>[0]>().toEqualTypeOf<core.CodeAction>();
    expectTypeOf<Parameters<core.InputApi["set"]>[1]>().toEqualTypeOf<
      Partial<Omit<core.InputValues, "asks">>
    >();
    expectTypeOf<Parameters<core.EditorAdapter["applyLocal"]>[0]>().toEqualTypeOf<
      readonly core.TextChange[]
    >();
    expectTypeOf<Parameters<typeof core.webStorage>[0]>().toEqualTypeOf<
      core.WebStorageOptions | undefined
    >();
    expectTypeOf<Awaited<ReturnType<core.Storage["save"]>>>().toEqualTypeOf<core.StorageEntry>();
    expectTypeOf<Parameters<core.SessionApi["ran"]>[0]>().toEqualTypeOf<core.Cell>();
    expectTypeOf<ReturnType<core.DiffApi["diff"]>>().toEqualTypeOf<core.LineDiff>();
    expectTypeOf<core.Model["snapshot"]>().toEqualTypeOf<core.CoreSnapshot>();
    expectTypeOf<NonNullable<core.SandboxOptions["consent"]>>().toEqualTypeOf<core.Consent>();
    expectTypeOf<element.Consent>().toEqualTypeOf<core.Consent>();
  });

  it("getSnapshot is a read-only function property, as subscribe is, on each type of a playground", () => {
    // Whether the member is marked `readonly`: identical to its `Readonly` copy.
    type Marked<T, K extends keyof T> =
      (<V>() => V extends Pick<T, K> ? 1 : 2) extends <V>() => V extends Readonly<Pick<T, K>>
        ? 1
        : 2
        ? true
        : false;
    expectTypeOf<Marked<core.Playground, "getSnapshot">>().toEqualTypeOf<true>();
    expectTypeOf<Marked<core.PlaygroundCore, "getSnapshot">>().toEqualTypeOf<true>();
    expectTypeOf<Marked<core.Model, "getSnapshot">>().toEqualTypeOf<true>();
    expectTypeOf<Marked<core.PlaygroundCore, "subscribe">>().toEqualTypeOf<true>();
  });
});
