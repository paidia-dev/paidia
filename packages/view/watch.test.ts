/**
 * The parts of the playground's view each draw their own slice (docs/plan.md D140): `watch()`
 * over the picks of `slices.ts`, on a playground whose kernel runs over an engine the test drives.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineState } from "../kernel/engine.ts";
import { type Item, type Manifest, TRACE_KIND } from "../protocol/index.ts";
import type { EditorAdapter, EditorOptions } from "../core/editor.ts";
import { createPlayground, type PlaygroundModel, type PlaygroundSnapshot } from "../core/facade.ts";
import { fakeLanguage, fakeRegistry } from "../core/kernel-fake.ts";
import { CONTROLS } from "../core/controls/builtin.ts";
import { control, controlSnapshot, defineControl, loadControl } from "../core/controls/index.ts";
import { createTranslator } from "../core/i18n.ts";
import { createRegions, type ViewContext } from "./regions.ts";
import {
  CONTROL_READS,
  codeSlice,
  paneSlice,
  statusSlice,
  tabsSlice,
  toolbarSlice,
} from "./slices.ts";
import { watch } from "./watch.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const toy = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["outputs"], variants: [] }],
  outputs: [
    { id: "run", title: "Output", triggers: ["run"] },
    { id: "graph", title: "Graph", triggers: ["demand"] },
  ],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

/** An engine that is ready at once and answers each run with one line. */
class FakeEngine {
  state: EngineState = { kind: "idle" };
  failure: unknown;
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  readonly negotiated = { host: [], worker: [] };
  readonly #states = new Set<(state: EngineState) => void>();
  readonly #texts = new Set<(text: string) => void>();
  /** The worker answers `initialize`, and nothing else is asked of it here. */
  readonly channel = {
    send: (text: string) => {
      const { id, method } = JSON.parse(text) as { id?: number; method?: string };
      if (method !== "initialize" || id === undefined) return;
      const answer = JSON.stringify({ jsonrpc: "2.0", id, result: { capabilities: {} } });
      queueMicrotask(() => {
        for (const handler of [...this.#texts]) handler(answer);
      });
    },
    subscribe: (handler: (text: string) => void) => this.#texts.add(handler),
    unsubscribe: (handler: (text: string) => void) => this.#texts.delete(handler),
  };
  stuck() {
    return false;
  }
  downloadOf() {
    return this.download;
  }
  onState(handler: (state: EngineState) => void) {
    this.#states.add(handler);
    return () => this.#states.delete(handler);
  }
  set(state: EngineState) {
    this.state = state;
    for (const handler of [...this.#states]) handler(state);
  }
  async activate() {
    if (this.state.kind !== "ready") this.set({ kind: "ready", variant: 0 });
  }
  async produce(params: { output: string }) {
    const items: Item[] = [{ kind: "text/plain", data: params.output }];
    return { status: "ok", items };
  }
  text(): string | undefined {
    return undefined;
  }
  release() {}
  async reset() {}
  close() {
    this.set({ kind: "idle" });
  }
}

const made: PlaygroundModel[] = [];
afterEach(() => {
  for (const pg of made.splice(0)) pg.dispose();
});

let rigs = 0;
function rig(): PlaygroundModel {
  const scope = `view-${++rigs}`;
  const language = fakeLanguage({ manifest: toy, engine: new FakeEngine() });
  fakes.set(
    scope,
    fakeRegistry(async () => language),
  );
  const pg = createPlayground({ language: "toy", code: "let x = 1", scope });
  made.push(pg);
  return pg;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Each part's pick watched, and how many times each drew. */
function parts(pg: PlaygroundModel) {
  const drawn = { toolbar: 0, code: 0, tabs: 0, status: 0, pane: 0, regions: 0 };
  const regions = createRegions(
    ["toolbar-end", "below-code", "output-start", "below-output"],
    {} as ViewContext,
    () => {},
  );
  const count = (name: keyof typeof drawn) => () => {
    drawn[name]++;
  };
  const offs = [
    watch(
      pg,
      toolbarSlice(pg, () => ({})),
      count("toolbar"),
    ),
    watch(
      pg,
      codeSlice(
        pg,
        () => undefined,
        () => 0,
      ),
      count("code"),
    ),
    watch(pg, tabsSlice, count("tabs")),
    watch(pg, statusSlice, count("status")),
    watch(pg, paneSlice(["run"]), count("pane")),
    watch(pg, (s) => regions.pick(s, { output: "run" }), count("regions")),
  ];
  return {
    drawn,
    reset: () => {
      for (const name of Object.keys(drawn)) drawn[name as keyof typeof drawn] = 0;
    },
    off: () => {
      for (const off of offs) off();
    },
  };
}

/** An editor of the site's own, with no page: `type` is the reader's typing in it. */
function siteEditor() {
  let text = "";
  let options: EditorOptions | undefined;
  const editor: Partial<EditorAdapter> = {
    text: () => text,
    selection: () => ({ from: text.length, to: text.length }),
    destroy: () => {},
  };
  return {
    make(given: EditorOptions): EditorAdapter {
      options = given;
      text = given.doc;
      return editor as EditorAdapter;
    },
    type(insert: string): void {
      const at = text.length;
      text += insert;
      options?.onLocalChange?.({ changes: [{ from: at, to: at, insert }], text, typed: true });
      options?.onChange?.({ text, remote: false });
    },
  };
}

describe("the view's parts", () => {
  it("each draws once at the start, and the tabs again when the package names its outputs", async () => {
    const pg = rig();
    const view = parts(pg);
    expect(view.drawn).toEqual({ toolbar: 1, code: 1, tabs: 1, status: 1, pane: 1, regions: 1 });
    await pg.ready;
    await settle();
    expect(view.drawn.tabs).toBe(2);
    view.off();
  });

  it("typing a character in the editor redraws no part: no tab, no toolbar control, no pane", async () => {
    const pg = rig();
    const page = siteEditor();
    await pg.attach({} as HTMLElement, { editor: page.make });
    await pg.run();
    // The first character leaves the run's output stale: every part that shows it says so.
    page.type(" ");
    await settle();
    const view = parts(pg);
    view.reset();
    page.type("+");
    await settle();
    expect(pg.snapshot.code).toBe("let x = 1 +");
    expect(view.drawn).toEqual({ toolbar: 0, code: 0, tabs: 0, status: 0, pane: 0, regions: 0 });
    // A run is news to the toolbar (Stop), the status and the pane, not to the tabs.
    await pg.run();
    await settle();
    expect(view.drawn.tabs).toBe(0);
    expect(view.drawn.toolbar).toBeGreaterThan(0);
    expect(view.drawn.status).toBeGreaterThan(0);
    expect(view.drawn.pane).toBeGreaterThan(0);
    view.off();
  });

  it("the toolbar follows each key that a built-in control reads, and what a site's control says", async () => {
    const pg = rig();
    await pg.run();
    const read = new Set<string>();
    const snapshot = new Proxy(controlSnapshot(pg), {
      get(from, key) {
        read.add(String(key));
        return Reflect.get(from, key);
      },
    });
    // No toolbar draws `mark`, which reads the code: it needs the `markers` of a `<paidia-control>`.
    for (const { name } of CONTROLS.filter((row) => row.name !== "mark"))
      (await loadControl(name))?.state(snapshot, createTranslator("en"));
    expect([...read].filter((key) => !(CONTROL_READS as readonly string[]).includes(key))).toEqual(
      [],
    );

    const points = pg.use({ name: "acme.other", install: (host) => host.slice({ n: 0 }) });
    defineControl({
      name: "acme.points",
      state: ({ ext }) => ({ label: `${ext?.["acme.other"]?.n}` }),
    });
    let drawn = 0;
    const site = () => [control(pg, "acme.points").state(createTranslator("en"))];
    const off = watch(
      pg,
      toolbarSlice(pg, () => ({}), site),
      () => drawn++,
    );
    points.set({ n: 1 });
    await settle();
    expect(drawn).toBe(2);
    off();
  });

  it("before the editor, a change of the code redraws the code alone", async () => {
    const pg = rig();
    await pg.ready;
    // The site's first change makes the text foreign (D105), which the pane shows.
    pg.applyChanges([{ from: 0, to: 0, insert: "a" }]);
    await settle();
    const view = parts(pg);
    view.reset();
    pg.applyChanges([{ from: 0, to: 0, insert: "b" }]);
    await settle();
    expect(view.drawn).toEqual({ toolbar: 0, code: 1, tabs: 0, status: 0, pane: 0, regions: 0 });
    view.off();
  });

  it("the code wraps where the editor that follows will, beside its numbers only in CodeMirror (D170)", () => {
    const pg = rig();
    const drawn = () => {
      const slice = codeSlice(
        pg,
        () => undefined,
        () => 0,
      )(pg.snapshot);
      return [slice?.wrap, slice?.numbered, slice?.label !== undefined, slice?.edited];
    };
    pg.update({ label: "The code" });
    for (const editor of ["none", "plain", "basic", "full"] as const)
      for (const wrap of [false, true]) {
        pg.update({ editor, wrap });
        const field = editor === "none" || editor === "plain";
        // It is named as a tab stop only where it scrolls.
        expect(drawn(), `${editor} ${wrap}`).toEqual([
          field || wrap,
          !field,
          !field && !wrap,
          editor !== "none",
        ]);
      }
  });

  it("what `disable` names is off before the editor too: no colours, no place for the numbers (D228)", () => {
    const pg = rig();
    const kept = { code: pg.code, tokens: [{ from: 0, to: 1, classes: "pg-t-keyword" }] };
    const drawn = () =>
      codeSlice(
        pg,
        () => kept,
        () => 0,
      )(pg.snapshot);
    expect(drawn()).toMatchObject({ tokens: kept.tokens, gutterless: false });
    pg.update({ disable: ["syntax-highlighting", "line-numbers"] });
    expect(drawn()).toMatchObject({ tokens: [], gutterless: true });
  });

  it("the pane follows the cursor for a picture with areas alone, in a step too (D268)", () => {
    const pg = rig();
    const at = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    const pointed = (...items: object[]) =>
      paneSlice(["run"])({
        ...pg.snapshot,
        pointed: at,
        outputs: { run: { items } },
      } as unknown as PlaygroundSnapshot).pointed;
    const picture = { kind: "image/svg+xml", data: "<svg/>" };
    const run = (item: object) => ({ kind: TRACE_KIND, data: { steps: [{ items: [item] }] } });
    expect(pointed(picture, run(picture))).toBeUndefined();
    expect(pointed(picture, { ...picture, areas: [] })).toBe(at);
    expect(pointed(run({ ...picture, areas: [] }))).toBe(at);
  });

  it("stops drawing once disposed", async () => {
    const pg = rig();
    const view = parts(pg);
    view.off();
    view.reset();
    await pg.ready;
    pg.applyChanges([{ from: 0, to: 0, insert: "b" }]);
    await settle();
    expect(Object.values(view.drawn).every((n) => n === 0)).toBe(true);
  });
});
