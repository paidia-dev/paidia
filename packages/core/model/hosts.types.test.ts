/**
 * The types a feature, a view, the element and the editor write against (docs/plan.md D137),
 * held by the calls their users write: `tsc` checks this file (`lint`), and a function below is
 * never run. One block per kind of user.
 */
import type { EditorState, Extension } from "@codemirror/state";
import { describe, expectTypeOf, it } from "vitest";
import type { PreloadStage } from "../../data/preload.ts";
import type { OutputSnapshot } from "../../data/snapshot.ts";
import type { StatesSource } from "../../data/states.ts";
import type { By, EngineState, Prepared, Provenance } from "../../kernel/index.ts";
import {
  type Deferred,
  type Manifest,
  METHOD,
  type PageRequest,
  type ParamValue,
  type Published,
  type Role,
  type WorkerMethod,
} from "../../protocol/index.ts";
import type { Cell } from "../cells.ts";
import type { Control } from "../controls/control.ts";
import type { EditorAdapter, EditorAid, EditorOptions } from "../editor.ts";
import type { ReadersCode } from "../editor/code.ts";
import type { ATTRIBUTES, EDITOR_AIDS, EditorAid as Word } from "../../data/attributes.ts";
import type { createPlayground, PlaygroundModel } from "../facade.ts";
import type { AnyFeatureRow, FeatureRow, FeatureWhen, Placement } from "../features/table.ts";
import { FEATURES } from "../features/table.ts";
import { lspFeature } from "../index.ts";
import type * as core from "../index.ts";
import type { LspLink } from "../lsp-session.ts";
import type { Opened, OpenedStep } from "../opened.ts";
import type {
  AutorunGate,
  CanvasRun,
  CanvasServing,
  CoreFeature,
  CorePort,
  CoreStartQuestion,
  RemoteLink,
  RemoteNow,
  ServerClient,
  ServerEngine,
  ServerLink,
  StoredSource,
  WorkState,
} from "./core-port.ts";
import type { editorPartsChanged } from "./editor-attach.ts";
import type { PlaygroundEventMap, PlaygroundEvents } from "./events.ts";
import type { ItemCtx, SiteItemCtx } from "../../view/items/types.ts";
import type {
  AfterPart,
  CodeLines,
  ComposedDocument,
  Contribution,
  Disposer,
  DocumentContribution,
  DocumentPart,
  EditorContext,
  EditorPart,
  FilePart,
  LinesContext,
  EngineCallOptions,
  Feature,
  FeatureApis,
  FeatureHost,
  PackageInfo,
  RunInputs,
  RunServeContext,
  StartQuestion,
  Trigger,
} from "./feature.ts";
import type { HostsState } from "./hosts.ts";
import type { Model } from "../facade.ts";
import type { Parts } from "./parts.ts";
import type {
  PlaygroundOptions,
  PlaygroundSnapshot,
  PlaygroundUpdate,
  RemoteState,
  RunOptions,
  RunResult,
} from "./types.ts";

// A site's events and feature, declared as a site does: on the package's entry.
declare module "@paidia/core" {
  interface PlaygroundEvents {
    "acme.counted": { n: number };
  }
  interface FeatureApis {
    "acme.count": { count(): number };
    "acme.steps": { inspect(tag: string): Promise<string | undefined> };
  }
}

describe("a site's augmentation of `@paidia/core`", () => {
  it("reaches emit, addEventListener, feature() and a map built on the entry's", () => {
    const site = async (host: FeatureHost, pg: PlaygroundModel) => {
      expectTypeOf(host.emit("acme.counted", { n: 1 })).toBeBoolean();
      // @ts-expect-error the detail is the declared one.
      host.emit("acme.counted", { n: "1" });
      expectTypeOf(await pg.feature("acme.count")).toEqualTypeOf<{ count(): number }>();
      pg.addEventListener("acme.counted", (event) =>
        expectTypeOf(event.detail).toEqualTypeOf<{ n: number }>(),
      );
    };
    expectTypeOf(site).toBeFunction();
    // An element's event map made from the entry's sees it too.
    interface ElementEvents extends core.PlaygroundEventMap {}
    expectTypeOf<ElementEvents["acme.counted"]>().toEqualTypeOf<CustomEvent<{ n: number }>>();
  });

  it("the names a site's feature writes are the entry's", () => {
    expectTypeOf<core.By>().toEqualTypeOf<By>();
    expectTypeOf<core.Deferred>().toEqualTypeOf<Deferred>();
    expectTypeOf<core.Provenance>().toEqualTypeOf<"site" | "reader" | "foreign">();
    expectTypeOf<core.RangeInput>().not.toBeAny();
    expectTypeOf<core.MethodHandler<string, number>>().not.toBeAny();
    expectTypeOf<core.CodeRange>().not.toBeAny();
    expectTypeOf<core.PlaygroundEvents>().toEqualTypeOf<PlaygroundEvents>();
  });
});

describe("the editor's extension point", () => {
  it("a feature's part, per rung, and where the model keeps it", () => {
    expectTypeOf<FeatureHost["editor"]["part"]>().toEqualTypeOf<(part: EditorPart) => Disposer>();
    expectTypeOf<NonNullable<EditorPart["codemirror"]>["load"]>().toEqualTypeOf<
      () => Promise<(context: EditorContext) => Extension>
    >();
    expectTypeOf<EditorContext>().toEqualTypeOf<{
      readonly readersCode: (state: EditorState) => ReadersCode;
      readonly disabled: ReadonlySet<EditorAid>;
      readonly rung: "basic" | "full";
    }>();
    expectTypeOf<HostsState["editorParts"]>().toEqualTypeOf<Map<EditorPart, string>>();
    expectTypeOf<typeof editorPartsChanged>().toEqualTypeOf<(me: Parts) => void>();
  });

  it("a `lines` part on `plain` and `none`: the lines' elements, hidden lines, numbers, a change (D152)", () => {
    const notes = (host: FeatureHost, load: () => Promise<(context: EditorContext) => Extension>) =>
      // A part for every rung: CodeMirror's, and the lines of the field and the static code.
      host.editor.part({
        codemirror: { load },
        lines: {
          load: async () => (lines, ctx) => {
            expectTypeOf(ctx.rung).toEqualTypeOf<"plain" | "none">();
            const shown = lines.hide(3, 5);
            expectTypeOf(lines.number(6)).toEqualTypeOf<number | undefined>();
            return () => shown();
          },
        },
      });
    // A part that marks the checked lines, again at each drawing.
    const checked = (host: FeatureHost, upTo: () => number) =>
      host.editor.part({
        lines: {
          load: async () => (lines) => {
            const mark = () => {
              for (const [n, line] of lines.elements().entries())
                line.classList.toggle("pg-checked", n < upTo());
            };
            mark();
            return lines.onChange(mark);
          },
        },
      });
    expectTypeOf(notes).returns.toEqualTypeOf<Disposer>();
    expectTypeOf(checked).returns.toEqualTypeOf<Disposer>();
    expectTypeOf<NonNullable<EditorPart["lines"]>["load"]>().toEqualTypeOf<
      () => Promise<(lines: CodeLines, context: LinesContext) => Disposer>
    >();
    expectTypeOf<keyof CodeLines>().toEqualTypeOf<
      "elements" | "hide" | "number" | "onChange" | "describe"
    >();
    expectTypeOf<CodeLines["elements"]>().returns.toEqualTypeOf<readonly HTMLElement[]>();
    expectTypeOf<LinesContext>().toEqualTypeOf<{
      readonly rung: "plain" | "none";
      readonly disabled: ReadonlySet<EditorAid>;
    }>();
  });
});

describe("what an item view asks of the playground that produced the item", () => {
  it("a feature's frozen API, synchronously, never a connection (D152)", () => {
    const tags = async (ctx: ItemCtx, tag: string) => {
      const detail = await ctx.feature("acme.steps")?.inspect(tag);
      expectTypeOf(detail).toEqualTypeOf<string | undefined>();
      expectTypeOf(ctx.feature("lsp")).toEqualTypeOf<FeatureApis["lsp"] | undefined>();
      // @ts-expect-error a name no feature declares.
      ctx.feature("acme.nothing");
      // The output the item belongs to, which a feature's API names (D95).
      expectTypeOf(ctx.output).toEqualTypeOf<string | undefined>();
    };
    expectTypeOf(tags).toBeFunction();
    // A site's view reads the same but the package index and `foreign` (D124).
    expectTypeOf<keyof SiteItemCtx>().toEqualTypeOf<
      "language" | "translator" | "linker" | "output" | "act" | "feature"
    >();
    expectTypeOf<SiteItemCtx["feature"]>().toEqualTypeOf<ItemCtx["feature"]>();
  });
});

describe("the words `disable` takes", () => {
  it("are one list: the attribute's values, the model's option and the feature's", () => {
    type Values = (typeof ATTRIBUTES.disable.values)[number];
    expectTypeOf<Values>().toEqualTypeOf<(typeof EDITOR_AIDS)[number]>();
    expectTypeOf<EditorAid>().toEqualTypeOf<Values>();
    expectTypeOf<Word>().toEqualTypeOf<Values>();
    expectTypeOf<NonNullable<PlaygroundOptions["disable"]>[number]>().toEqualTypeOf<Values>();
    expectTypeOf<EditorContext["disabled"]>().toEqualTypeOf<ReadonlySet<Values>>();
    expectTypeOf<PlaygroundSnapshot["disable"]>().toEqualTypeOf<readonly Values[]>();
  });
});

describe("a control's key and command", () => {
  it("are data on the control", () => {
    expectTypeOf<Control["key"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<Control["command"]>().toEqualTypeOf<true | undefined>();
  });
});

describe("what a view and the element read of a playground", () => {
  it("a feature's API by its name, the snapshot's parts and states, every event", () => {
    const read = async (pg: PlaygroundModel, model: Model) => {
      expectTypeOf(await pg.feature("marks")).toEqualTypeOf<FeatureApis["marks"]>();
      expectTypeOf(await model.feature("lsp")).toEqualTypeOf<FeatureApis["lsp"]>();
      expectTypeOf(pg.select((s) => s.states).get()).toEqualTypeOf<readonly string[]>();
      expectTypeOf(pg.snapshot.states).toEqualTypeOf<readonly string[]>();
      expectTypeOf(pg.subscribe).toEqualTypeOf<(listener: () => void) => () => void>();
      // One listener, every event, for a wrapper that passes them on.
      const forward = (host: HTMLElement) =>
        model.onEvent(({ type, detail, cancelable }) => {
          host.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, cancelable }));
        });
      expectTypeOf(forward).returns.toEqualTypeOf<Disposer>();
    };
    expectTypeOf(read).toBeFunction();
    expectTypeOf<keyof PlaygroundEvents>().toEqualTypeOf<
      | "playground-state"
      | "playground-change"
      | "playground-items"
      | "playground-diagnostics"
      | "playground-link"
      | "playground-input"
      | "playground-ask"
      | "acme.counted"
    >();
    expectTypeOf<PlaygroundEventMap["playground-state"]>().toEqualTypeOf<
      CustomEvent<PlaygroundEvents["playground-state"]>
    >();
  });
});

describe("what a page changes on a live playground", () => {
  it("argv and inputs among the rest, by the options' own names", () => {
    const change = (pg: PlaygroundModel, model: Model) => {
      pg.update({ argv: "-v", inputs: ["stdin"], stdin: "42\n", followDelayMs: 250 });
      pg.update({ notes: [], afterCode: "assert (f 1 = 2)", files: [{ name: "a.ml", text: "" }] });
      model.update({ inputs: true, editor: "plain", readOnly: true });
      // An attribute taken away: `undefined` takes the option away.
      const attribute = null as string | null;
      model.update({ argv: attribute ?? undefined, label: undefined });
    };
    expectTypeOf(change).toBeFunction();
    expectTypeOf<PlaygroundUpdate["argv"]>().toEqualTypeOf<PlaygroundOptions["argv"] | undefined>();
    expectTypeOf<PlaygroundUpdate["inputs"]>().toEqualTypeOf<
      PlaygroundOptions["inputs"] | undefined
    >();
    expectTypeOf<Parameters<Model["update"]>[0]>().toEqualTypeOf<PlaygroundUpdate>();
  });
});

describe("a feature's host, by concern", () => {
  it("the document: a contribution, the code's changes, the composed text", () => {
    const feature: Feature<Contribution> = {
      name: "acme.prelude",
      install: (host) => {
        expectTypeOf(host.options()).toEqualTypeOf<Readonly<PlaygroundOptions>>();
        // The package, as `examples` reads it: a site's feature reads the same.
        const facts = host.package();
        expectTypeOf(facts).toEqualTypeOf<PackageInfo | undefined>();
        if (facts) {
          expectTypeOf(facts.manifest.examples[0]?.path).toEqualTypeOf<string | undefined>();
          expectTypeOf(facts.base).toEqualTypeOf<URL>();
          expectTypeOf(facts.variant).toBeNumber();
          expectTypeOf(facts.negotiated.worker).toEqualTypeOf<readonly string[]>();
        }
        host.document.onCode((change) => expectTypeOf(change.code).toBeString());
        expectTypeOf(host.document.composed()).toEqualTypeOf<ComposedDocument>();
        expectTypeOf(host.document.composed().provenance).toEqualTypeOf<
          "site" | "reader" | "foreign"
        >();
        return host.document.contribute(() => ({
          before: [{ name: "prelude", code: "let x = 1", provenance: "site" }],
        }));
      },
    };
    expectTypeOf(feature).toExtend<Feature>();
    expectTypeOf<DocumentPart["name"]>().toEqualTypeOf<string>();
    expectTypeOf<DocumentContribution["before"]>().toEqualTypeOf<
      readonly DocumentPart[] | undefined
    >();
  });

  it("the document: hidden text after the code and files beside it, each with who wrote it (D152)", () => {
    const notes = (host: FeatureHost, suffix: string, text: string, since: number) =>
      host.document.contribute(() => ({
        after: [{ name: "notes", code: suffix, provenance: "site" }],
        files: [{ name: "a.ml", text, provenance: "site", since }],
      }));
    expectTypeOf(notes).returns.toEqualTypeOf<Contribution>();
    expectTypeOf<DocumentContribution["after"]>().toEqualTypeOf<readonly AfterPart[] | undefined>();
    expectTypeOf<DocumentContribution["files"]>().toEqualTypeOf<readonly FilePart[] | undefined>();
    expectTypeOf<keyof FilePart>().toEqualTypeOf<
      "name" | "text" | "provenance" | "since" | "made"
    >();
    expectTypeOf<keyof AfterPart>().toEqualTypeOf<"name" | "code" | "provenance" | "since">();
    expectTypeOf<ComposedDocument["codeEnd"]>().toBeNumber();
  });

  it("a run: what it waits for, what it is given, what holds it back, what it made", () => {
    const install = (host: FeatureHost) => {
      // A session (a later wave's): it waits before a run and adds to what a run is given.
      host.run.beforeRun(async (kind) => {
        expectTypeOf(kind).toEqualTypeOf<"reader" | "site" | "auto">();
      });
      host.run.inputs((output, given, trigger) => {
        expectTypeOf(trigger).toEqualTypeOf<Trigger>();
        return output === "run" ? { ...given, argv: ["-v"] } : given;
      });
      host.hold((start) => start.kind === "auto" && !start.check);
      host.outputs.invalidate(["run", "tests"]);
      host.onReset(async () => {});
      // What puts back what the hook took away (D171), at once or by a promise.
      host.onReset(() => () => {});
      host.onReset(async () => async () => {});
      // @ts-expect-error what is no function puts nothing back.
      host.onReset(() => "the text");
    };
    expectTypeOf(install).toBeFunction();
    expectTypeOf<RunInputs>().toEqualTypeOf<
      {
        stdin?: string;
        argv?: readonly string[];
        options?: Readonly<Record<string, string>>;
      } & { readonly session?: never }
    >();
    expectTypeOf<StartQuestion["kind"]>().toEqualTypeOf<"reader" | "site" | "auto">();
    // Who asks, the event or the kernel's token, is no site feature's (D123).
    expectTypeOf<keyof StartQuestion>().toEqualTypeOf<"kind" | "check">();
  });

  it("the engine: a request by its row, a notification, a method the workers send", () => {
    const ask = async (host: FeatureHost, signal: AbortSignal, by: By) => {
      // The host names the document: a feature leaves the URI out.
      const answer = await host.engine.call(
        METHOD.hover,
        { position: { line: 0, character: 4 } },
        { by, signal, timeoutMs: 500 },
      );
      expectTypeOf(answer).toEqualTypeOf<Deferred>();
      host.engine.tell(METHOD.release, { refs: ["r1"] });
      // @ts-expect-error a cancellation is the kernel's to send.
      host.engine.tell(METHOD.cancelRequest, { id: 1 });
      host.engine.on(METHOD.diagnostics, async () => undefined);
      host.engine.onReady(async () => {});
      // @ts-expect-error a run is the model's: `model.run()`.
      await host.engine.call(METHOD.produce, { output: "run" });
      // The rows as published (D159): a run's admission kept, any other typed widely.
      const published: Published<typeof METHOD> = METHOD;
      // @ts-expect-error a run is the model's, whichever table names it.
      await host.engine.call(published.action, {} as never);
      await host.engine.call(published.step, {} as never);
    };
    expectTypeOf(ask).toBeFunction();
    expectTypeOf<Parameters<FeatureHost["engine"]["call"]>[0]>().toEqualTypeOf<
      PageRequest<unknown, unknown, "none" | "check">
    >();
    expectTypeOf<Parameters<FeatureHost["engine"]["on"]>[0]>().toEqualTypeOf<
      WorkerMethod<unknown, unknown> & { readonly during?: undefined }
    >();
    // Who asks is said by `by`: no `why`, no `during` reaches the connection from a feature.
    expectTypeOf<keyof EngineCallOptions>().toEqualTypeOf<"by" | "signal" | "timeoutMs">();
  });

  it("a run's request, answered with the run's output, id and kind, never its event (D145)", () => {
    const serve = (host: FeatureHost) => {
      const off = host.run.serve(
        METHOD.input,
        async ({ prompt }, { signal, output, run, kind }) => {
          expectTypeOf(prompt).toEqualTypeOf<string | undefined>();
          expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
          expectTypeOf(output).toBeString();
          expectTypeOf(run).toBeString();
          // The reader's press decides the focus; the press itself stays with the kernel.
          return kind === "reader" ? { text: "…" } : { eof: true as const };
        },
      );
      expectTypeOf(off).toEqualTypeOf<Disposer>();
      host.run.serve(METHOD.input, (_, context) => {
        // @ts-expect-error who pressed is the kernel's.
        void context.by;
        return { eof: true as const };
      });
      // @ts-expect-error a notification is heard, not answered.
      host.run.serve(METHOD.items, () => undefined);
      // @ts-expect-error a run is the page's request, not the worker's.
      host.run.serve(METHOD.produce, () => ({ status: "ok" }));
      // @ts-expect-error a run's request is answered for the run: run.serve().
      host.engine.on(METHOD.input, () => ({ eof: true }));
    };
    expectTypeOf(serve).toBeFunction();
    expectTypeOf<keyof RunServeContext>().toEqualTypeOf<"signal" | "output" | "run" | "kind">();
  });

  it("a session: its name on the wire, its reset and release, the parts that ran in it (D145)", () => {
    const session = async (
      host: FeatureHost,
      make: typeof createPlayground,
      cell: Cell,
      name: string,
    ) => {
      const wire = host.run.session();
      expectTypeOf(wire).toEqualTypeOf<string | undefined>();
      await host.engine.call(METHOD.reset, { session: name });
      host.engine.tell(METHOD.release, { refs: [], sessions: [name] });
      host.document.contribute(() => ({ before: [{ name: "a", code: "x", inSession: true }] }));
      // @ts-expect-error a feature never names the session: the model does.
      host.run.inputs((_output, given) => ({ ...given, session: name }));
      const pg = make({ language: "toy", session: "nb" });
      pg.update({ session: undefined });
      expectTypeOf(cell.session).toEqualTypeOf<string | undefined>();
    };
    expectTypeOf(session).toBeFunction();
  });

  it("its events and its states", () => {
    const declare = (host: FeatureHost) => {
      const kept: boolean = host.emit(
        "playground-items",
        { output: "run", items: [], final: true } as never,
        { cancelable: true },
      );
      expectTypeOf(kept).toBeBoolean();
      expectTypeOf(host.state("acme--graded", () => true)).toEqualTypeOf<Disposer>();
      host.onDispose(() => {});
    };
    expectTypeOf(declare).toBeFunction();
  });
});

describe("the core's own features", () => {
  it("a row of the table, its condition, and the port its feature gets", () => {
    expectTypeOf(FEATURES).toEqualTypeOf<readonly AnyFeatureRow[]>();
    expectTypeOf<FeatureRow<"lsp">["load"]>().toEqualTypeOf<
      () => Promise<Feature<FeatureApis["lsp"]>>
    >();
    // The definition keeps the port; what a package gives out has `install(host)` alone.
    expectTypeOf(lspFeature).toEqualTypeOf<Feature<core.LspApi>>();
    expectTypeOf(lspFeature.install).toEqualTypeOf<(host: FeatureHost) => core.LspApi>();
    expectTypeOf<FeatureWhen>().toEqualTypeOf<{
      readonly option?: (options: Readonly<PlaygroundOptions>) => boolean;
      readonly manifest?: (manifest: Manifest, options: Readonly<PlaygroundOptions>) => boolean;
      readonly placement?: (placement: Placement, options: Readonly<PlaygroundOptions>) => boolean;
    }>();
    expectTypeOf<Placement>().toEqualTypeOf<{
      readonly remote: boolean;
      readonly variant: number;
      readonly lacks: readonly string[];
    }>();
    expectTypeOf<CoreFeature["install"]>().toEqualTypeOf<
      (host: FeatureHost, core: CorePort) => unknown
    >();
    expectTypeOf<CorePort>().toEqualTypeOf<{
      source(source: StoredSource): () => void;
      loadStored(force: boolean, asked?: boolean, only?: StoredSource): Promise<boolean>;
      fallback(text: string, asked?: boolean, stdin?: string, opened?: Opened): void;
      edited(): boolean;
      replace(
        text: string,
        by?: By,
        whose?: Provenance,
        opened?: Opened,
      ): ((by?: By) => boolean) | undefined;
      opened(): Opened;
      reopen(opened: Opened): void;
      onOpened(listener: (step?: OpenedStep) => void): void;
      edit(text: string, step: OpenedStep): void;
      openKept(
        id: string,
        code: string,
        its: { stdin?: string | undefined; example?: string | undefined },
      ): Promise<boolean | undefined>;
      onNamed(listener: (names: ReadonlySet<string>) => void): void;
      says(part: () => WorkState): () => void;
      remote(state: (now: RemoteNow | undefined) => RemoteState | undefined): RemoteLink;
      autorun(original: string): Promise<AutorunGate | undefined>;
      server(client: ServerClient): ServerLink;
      sync(by: By): Promise<void>;
      published(): { source: StatesSource; code: string } | undefined;
      seedAt(snapshots: readonly OutputSnapshot[]): void;
      renew(output: string, reset?: boolean): void;
      params(
        given: (output: string) => Readonly<Record<string, ParamValue>> | undefined,
        chosen: (output: string) => Readonly<Record<string, string>> | undefined,
      ): Disposer;
      changeParams(change: () => void): void;
      ran(output: string): boolean;
      engineId(): number | undefined;
      mayGo(role?: Role): boolean;
      turned(): boolean;
      shows(by?: By): By;
      prepare(stage: PreloadStage): Promise<Prepared>;
      onMove(leave: () => void, arrive: () => void): Disposer;
      onSlept(handler: () => void): Disposer;
      hold(question: (start: CoreStartQuestion) => boolean): Disposer;
      beforeRun(
        hook: (
          kind: "reader" | "site" | "auto",
          check: () => void,
          signal: AbortSignal,
        ) => void | Promise<void>,
      ): Disposer;
      runFor(
        outputs: readonly string[],
        check: () => void,
        options?: Pick<RunOptions, "by" | "signal">,
      ): Promise<RunResult>;
      follow(): void;
      asks(by: By): () => void;
      held(by: By, again: (by: Event) => Promise<unknown>): boolean;
      activateFor(role: Role, by: By, again: (by: Event) => Promise<unknown>): Promise<boolean>;
      canvas(serve: (run: CanvasRun) => CanvasServing): void;
    }>();
    expectTypeOf<keyof CoreStartQuestion>().toEqualTypeOf<"kind" | "by" | "check" | "role">();
    expectTypeOf<CoreStartQuestion["by"]>().toEqualTypeOf<By | "auto">();
  });

  it("server: the session on an engine that hands out no connection", () => {
    const install = (_host: FeatureHost, core: CorePort) => {
      const link = core.server({
        connect: async (engine) => {
          if (!link.wanted()) return;
          link.state("starting");
          const made = await engine.shared(
            async () => engine.link.initialize({}, 1000),
            () => {},
          );
          const { version, text } = link.takeHeadless() ?? { version: 0, text: "" };
          engine.link.sync({
            method: "textDocument/didOpen",
            params: {
              textDocument: {
                uri: engine.uri,
                languageId: engine.languageId,
                version: version + 1,
                text,
              },
            },
          });
          link.state(made ? "ready" : "failed", new Error("no answer"));
        },
        dropped: () => {},
        lowered: () => {},
        sync: () => false,
        open: () => false,
        settled: () => undefined,
      });
      return link.foreign();
    };
    expectTypeOf(install).returns.toEqualTypeOf<boolean>();
    expectTypeOf<keyof ServerEngine>().toEqualTypeOf<
      "link" | "uri" | "languageId" | "shared" | "without" | "start"
    >();
    expectTypeOf<ServerEngine["link"]>().toEqualTypeOf<LspLink>();
    expectTypeOf<keyof ServerLink>().toEqualTypeOf<
      "wanted" | "asked" | "state" | "takeHeadless" | "foreign"
    >();
    expectTypeOf<ServerLink["takeHeadless"]>().toEqualTypeOf<
      () => { readonly version: number; readonly text: string } | undefined
    >();
    expectTypeOf<ServerLink["asked"]>().toEqualTypeOf<() => Promise<void>>();
  });

  it("autorun: the switch's rules on the model's facts, and the run it starts", () => {
    const install = async (host: FeatureHost, core: CorePort, near: Element) => {
      let current: By | undefined;
      const gate = await core.autorun("sha256-of-the-markup");
      if (!gate) return;
      core.hold((start) => start.by === current && !gate.permits());
      const withdraw = gate.enlist(near, async (by) => {
        current = by;
        await host.model.run(undefined, { by });
      });
      host.onDispose(withdraw);
    };
    expectTypeOf(install).toBeFunction();
    expectTypeOf<keyof AutorunGate>().toEqualTypeOf<"permits" | "enlist">();
  });

  it("the remote's asker: the remote now, the reader's agreement, the elements that name the host", () => {
    const install = (_host: FeatureHost, core: CorePort, by: By, button: Element) => {
      let asks = 0;
      const link = core.remote(
        (now) => now && { name: now.facts.name, host: now.facts.host, status: "consent", asks },
      );
      core.hold((start) => {
        const now = link.now();
        if (!now || now.consented || !now.reaches(start.check ? "lsp" : "outputs")) return false;
        if (start.by !== "auto" && link.allow(start.by)) return false;
        asks++;
        link.changed();
        return true;
      });
      expectTypeOf(link.now()?.engine).toEqualTypeOf<EngineState | undefined>();
      expectTypeOf(link.names(button, true)).toEqualTypeOf<Disposer>();
      expectTypeOf(link.allow(by)).toBeBoolean();
    };
    expectTypeOf(install).toBeFunction();
    expectTypeOf<keyof RemoteNow>().toEqualTypeOf<
      | "facts"
      | "workers"
      | "consented"
      | "turned"
      | "follows"
      | "agreed"
      | "agreedToRun"
      | "declined"
      | "namesHost"
      | "again"
      | "resting"
      | "engine"
      | "failure"
      | "reaches"
    >();
  });

  it("use() and needs take one as they take a site's", () => {
    const install = (model: Model, cells: Feature<{ uses(): readonly string[] }>) => {
      expectTypeOf(model.use(cells)).toEqualTypeOf<{ uses(): readonly string[] }>();
      expectTypeOf<Model["use"]>().toEqualTypeOf<<Api>(feature: Feature<Api>) => Api>();
      // A feature that asks for a second argument is no feature a site can give: nothing passes one.
      // @ts-expect-error `install` takes the host alone.
      model.use({ name: "acme.port", install: (_host: FeatureHost, _core: unknown) => 1 });
      // A site's feature written inline still types its host.
      model.use({
        name: "acme.a",
        install: (host) => expectTypeOf(host).toEqualTypeOf<FeatureHost>(),
      });
      const after: Feature = { name: "acme.after", needs: [cells], install: () => {} };
      return after;
    };
    expectTypeOf(install).toBeFunction();
  });

  it("the port is no export of `@paidia/core`; the rows are", () => {
    // @ts-expect-error the core's port stays inside the model.
    type Port = core.CorePort;
    expectTypeOf<core.FeatureHost>().toEqualTypeOf<FeatureHost>();
    expectTypeOf<(typeof core)["METHOD"]>().toEqualTypeOf<Published<typeof METHOD>>();
    // The same rows, but a request's admission short of a run, and each limit, typed widely (D159).
    expectTypeOf<(typeof core)["METHOD"]["step"]["admits"]>().toEqualTypeOf<"none" | "check">();
    expectTypeOf<(typeof core)["METHOD"]["produce"]["admits"]>().toEqualTypeOf<"run">();
    expectTypeOf<(typeof core)["METHOD"]["step"]["limits"]["timeoutMs"]>().toEqualTypeOf<number>();
    expectTypeOf<(typeof core)["METHOD"]["release"]["admits"]>().toEqualTypeOf<"none">();
    expectTypeOf<Port>().toBeAny();
  });
});

describe("an editor of the site's own (D213)", () => {
  it("needs these members alone, and is told of a change in one object", () => {
    type Needed = {
      [K in keyof EditorAdapter]-?: undefined extends EditorAdapter[K] ? never : K;
    }[keyof EditorAdapter];
    expectTypeOf<Needed>().toEqualTypeOf<
      | "applyLocal"
      | "applyRemote"
      | "destroy"
      | "focus"
      | "insert"
      | "selection"
      | "setReadOnly"
      | "setText"
      | "text"
    >();
    const reports = ({ onLocalChange, onChange }: EditorOptions) => {
      onLocalChange?.({ changes: [{ from: 0, to: 0, insert: "a" }], text: "a", typed: true });
      onChange?.({ text: "a", remote: false });
    };
    expectTypeOf(reports).returns.toEqualTypeOf<void>();
  });
});
