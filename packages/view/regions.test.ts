/**
 * The regions (docs/plan.md D140): when each row shows, from the snapshot and its place, and the
 * loop that loads, keeps and places their views, over a DOM of plain objects. The views themselves
 * are drawn in the browser (`tests/input.spec.ts`, `tests/remote.spec.ts`, `tests/regions.spec.ts`).
 */
import { beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import type { PlaygroundModel, PlaygroundSnapshot } from "../core/facade.ts";
import type { Translator } from "../core/i18n.ts";
import { askedBy } from "../core/runs.ts";
import {
  type AskedLine,
  createRegions,
  regionContext,
  REGIONS,
  type RegionAt,
  type RegionPlace,
  type RegionRow,
  type ViewContext,
} from "./regions.ts";

const values = { kinds: ["stdin"], stdin: "", argv: "", options: {} } as const;
const snapshot = (over: Partial<Record<string, unknown>> = {}) =>
  ({
    input: {},
    language: {
      outputs: [
        { id: "run", title: "Output", triggers: ["run"], takes: ["stdin"] },
        { id: "lines", title: "Lines", triggers: ["change"] },
      ],
    },
    state: {},
    degraded: [],
    asking: null,
    progress: {},
    editorRung: "full",
    ...over,
  }) as unknown as PlaygroundSnapshot;

const regions = createRegions(
  ["toolbar-end", "above-code", "below-code", "output-start", "below-output"],
  {} as ViewContext,
  () => {},
);
const names = REGIONS.map((row) => row.name);
const at = (s: PlaygroundSnapshot, output?: string, page?: Element) =>
  Object.fromEntries(regions.pick(s, { output, page }).map((value, i) => [names[i], value]));

describe("the regions' rows", () => {
  it("are the files above the code, the question which of two versions to keep, an exercise's hints and the input fields below it, the line a program asks for below the output, the remote's question at an output's start, the session chip at the toolbar's end", () => {
    expect(REGIONS.map((row) => [row.name, row.place])).toEqual([
      ["files", "above-code"],
      ["hidden-code", "above-code"],
      ["two-versions", "below-code"],
      ["hints", "below-code"],
      ["input-fields", "below-code"],
      ["input-line", "below-output"],
      ["remote-notice", "output-start"],
      ["session-chip", "toolbar-end"],
    ]);
  });

  it("go to five places, and may hold theirs from what the page's element holds", () => {
    expectTypeOf<RegionPlace>().toEqualTypeOf<
      "toolbar-end" | "above-code" | "below-code" | "output-start" | "below-output"
    >();
    expectTypeOf<RegionAt["page"]>().toEqualTypeOf<Element | undefined>();
    expectTypeOf<RegionRow<unknown>["holds"]>().toEqualTypeOf<
      ((s: PlaygroundSnapshot, at: RegionAt) => boolean) | undefined
    >();
  });

  it("show nothing without a place, and nothing on a snapshot that asks for nothing", () => {
    expect(regions.pick(snapshot(), undefined)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(at(snapshot(), "run")).toEqual({
      files: undefined,
      "hidden-code": undefined,
      "two-versions": undefined,
      hints: undefined,
      "input-fields": undefined,
      "input-line": undefined,
      "remote-notice": undefined,
      "session-chip": undefined,
    });
  });

  it("show the files beside the code on the rungs without CodeMirror, and hold their row while the page's markup promises them", () => {
    const files = [{ name: "lib.echo", text: "lib" }];
    expect(at(snapshot({ files, editorRung: "plain" }))["files"]).toBe(files);
    expect(at(snapshot({ files, editorRung: "none" }))["files"]).toBe(files);
    // CodeMirror draws them in the editor; an empty list is none.
    expect(at(snapshot({ files, editorRung: "basic" }))["files"]).toBeUndefined();
    expect(at(snapshot({ files: [], editorRung: "plain" }))["files"]).toBeUndefined();
    /** An element with the attribute `notes` or not, with a file's template or not. */
    const page = (notes: boolean, file: boolean) =>
      ({
        getAttribute: (name: string) => (notes && name === "notes" ? "" : null),
        querySelector: (selector: string) =>
          file && selector === ":scope > template[data-file]" ? {} : null,
      }) as unknown as Element;
    const held = (s: PlaygroundSnapshot, el: Element) => at(s, undefined, el)["files"];
    const plain = snapshot({ editorRung: "plain" });
    expect(held(plain, page(true, true))).toBeTypeOf("symbol");
    expect(held(plain, page(false, true))).toBeUndefined();
    expect(held(plain, page(true, false))).toBeUndefined();
    expect(held(snapshot(), page(true, true))).toBeUndefined();
    // The feature read them and found none: nothing is held.
    expect(held(snapshot({ editorRung: "plain", files: [] }), page(true, true))).toBeUndefined();
  });

  it("show the hidden code before the reader's on the rungs without CodeMirror, and say when a setup is in it (D242)", () => {
    const hidden = (over: object) => at(snapshot({ fixed: {}, ...over }))["hidden-code"];
    const both = { setup: "a = 1\n", prelude: "b = 2" };
    expect(hidden({ ...both, editorRung: "plain" })).toEqual({ text: "a = 1\nb = 2", setup: true });
    expect(hidden({ prelude: "b = 2", editorRung: "none" })).toEqual({
      text: "b = 2",
      setup: false,
    });
    // A prelude that is shown stands beside the code; CodeMirror folds the same in the editor.
    const shown = { fixed: { prelude: {} }, editorRung: "plain" };
    expect(hidden({ ...both, ...shown })).toEqual({ text: "a = 1", setup: true });
    expect(hidden({ prelude: "b = 2", ...shown })).toBeUndefined();
    expect(hidden({ ...both, editorRung: "basic" })).toBeUndefined();
  });

  it("show an exercise's controls and what the reader opened, and hold their row for what the page wrote (D172)", () => {
    const pick = (s: PlaygroundSnapshot, place: RegionAt) =>
      regions.pick(s, place)[names.indexOf("hints")];
    const help = (shown: string[], open: boolean, place: RegionAt = {}, over = {}) =>
      pick(
        snapshot({
          code: "mine",
          hints: { shown, left: 1, solution: { text: "x", shown: open, used: false } },
          ...over,
        }),
        place,
      );
    const controls = { left: 1, pressed: false, disabled: false };
    expect(help([], false)).toEqual({ controls, hints: [], solution: undefined });
    expect(help([], false, { disabled: true })).toMatchObject({ controls: { disabled: true } });
    const solution = { text: "x", code: "mine", usable: true, used: false };
    expect(help([], true)).toEqual({
      controls: { ...controls, pressed: true },
      hints: [],
      solution,
    });
    expect(help([], true, {}, { readOnly: true })).toMatchObject({ solution: { usable: false } });
    // A toolbar that names one says where they are: only what is open shows.
    const toolbar = { placesHelp: true };
    expect(help([], false, toolbar)).toBeUndefined();
    expect(help(["a"], false, toolbar)).toEqual({ hints: ["a"] });

    const page = (own: object) => ({ page: own as Element });
    for (const own of [{ hints: ["a"] }, { solution: "x" }]) {
      expect(pick(snapshot(), page(own))).toBeTypeOf("symbol");
      expect(pick(snapshot(), { ...page(own), ...toolbar })).toBeUndefined();
    }
    for (const own of [{}, { hints: [" ", 1], solution: "" }])
      expect(pick(snapshot(), page(own))).toBeUndefined();
  });

  it("show the fields of the output the place shows, once the feature holds its values", () => {
    const s = snapshot({ input: { run: values } });
    expect(at(s, "run")["input-fields"]).toMatchObject({
      decl: { id: "run" },
      values,
      cannotPause: false,
    });
    expect(at(snapshot({ input: { run: values }, degraded: ["input"] }), "run")).toMatchObject({
      "input-fields": { cannotPause: true },
    });
    expect(at(s, "lines")["input-fields"]).toBeUndefined();
    expect(at(s)["input-fields"]).toBeUndefined();
  });

  it("show the line a program asks for, under any output, unless a listener took the request", () => {
    const asking = { output: "run", run: "r1", prompt: "", focus: false, line: true, timed: false };
    // It names the output that asks, where the package has another.
    const waits = true;
    expect(at(snapshot({ asking }), "lines")["input-line"]).toEqual({
      ...{ asking, title: "Output", waits },
    });
    const language = { outputs: [{ id: "run", title: "Output", triggers: ["run"] }] };
    expect(at(snapshot({ asking, language }), "run")["input-line"]).toEqual({ asking, waits });
    expect(
      at(snapshot({ asking: { ...asking, line: false } }), "run")["input-line"],
    ).toBeUndefined();
    // Answered, it stays while that run goes on, unless a listener takes the next request.
    const row = REGIONS.find(({ name }) => name === "input-line") as RegionRow<AskedLine>;
    const last = { asking, title: undefined, since: 5, waits };
    const then = (over: object) => row.stays?.(snapshot(over), { output: "run" }, last);
    expect(then({ progress: { run: { since: 5 } } })).toEqual({ ...last, waits: false });
    expect(then({ progress: { run: { since: 6 } } })).toBeUndefined();
    expect(then({})).toBeUndefined();
    const taken = { ...asking, line: false };
    expect(then({ progress: { run: { since: 5 } }, asking: taken })).toBeUndefined();
  });

  it("ask about the remote once a press was held back, or to check the code; never before", () => {
    const remote = (r: object) => snapshot({ state: { remote: { host: "h.test", ...r } } });
    expect(at(remote({ status: "consent" }), "run")["remote-notice"]).toBeUndefined();
    expect(at(remote({ status: "connected", asks: 2 }), "run")["remote-notice"]).toBeUndefined();
    expect(at(remote({ status: "consent", asks: 2 }), "run")["remote-notice"]).toEqual({
      host: "h.test",
      check: false,
      asks: 2,
    });
    expect(at(remote({ status: "consent", check: true }), "run")["remote-notice"]).toEqual({
      host: "h.test",
      check: true,
      asks: 0,
    });
  });
});

/** An element as the loop uses one: attributes, and whether it was taken out. */
class FakeElement {
  readonly attributes = new Map<string, string>();
  removed = false;
  hasAttribute = (name: string) => this.attributes.has(name);
  getAttribute = (name: string) => this.attributes.get(name) ?? null;
  setAttribute = (name: string, value: string) => void this.attributes.set(name, value);
  removeAttribute = (name: string) => void this.attributes.delete(name);
  appendChild = (child: unknown) => child;
  addEventListener() {}
  remove() {
    this.removed = true;
  }
}

beforeAll(() => {
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => new FakeElement(),
  };
});

it("the question's button does again what was held back, a check as a run (D174, D249)", () => {
  const did: string[] = [];
  const pg = { activate: async () => void did.push("activate") } as unknown as PlaygroundModel;
  const { press } = regionContext(pg, () => ({}) as Translator);
  const again = async () => void did.push("again");
  const by = new Event("click");
  askedBy.set(pg, { by, again, held: true });
  press("activate", by);
  press("run", by);
  // A check is offered, which no press asked for: the last one was a run in the browser.
  askedBy.set(pg, { by, again, held: false });
  press("activate", by);
  expect(did).toEqual(["again", "again", "activate"]);
});

describe("the regions' loop", () => {
  /** A row of `below-code` whose value is the snapshot's `v`, and what its view was told. */
  function rig(ctx = {} as ViewContext) {
    const told: unknown[] = [];
    let loads = 0;
    let destroyed = 0;
    let placed = 0;
    const row: RegionRow<unknown> = {
      name: "test",
      place: "below-code",
      when: (s) => (s as unknown as { v?: unknown }).v,
      stays: (s, _at, last) => ((s as unknown as { stay?: true }).stay ? [last] : undefined),
      load: async () => {
        loads++;
        return () => ({
          update: (value) => void told.push(value),
          destroy: () => void destroyed++,
        });
      },
    };
    const regions = createRegions(["below-code"], ctx, () => placed++, [row]);
    const draw = (v?: unknown, stay?: true) =>
      regions.draw(
        regions.pick({ v, stay } as unknown as PlaygroundSnapshot, { output: undefined }),
      );
    const host = () => regions.hosts("below-code")[0] as unknown as FakeElement | undefined;
    return {
      regions,
      draw,
      host,
      told,
      counts: () => ({ loads, destroyed, placed }),
    };
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("loads a region's chunk at its first value, once, and places it when its view is there", async () => {
    const r = rig();
    r.draw();
    expect(r.counts().loads).toBe(0);
    r.draw({ n: 1 });
    r.draw({ n: 1 });
    expect(r.counts().loads).toBe(1);
    expect(r.host()).toBeUndefined();
    await settle();
    expect(r.host()?.getAttribute("data-region")).toBe("test");
    expect(r.told).toEqual([{ n: 1 }]);
    expect(r.counts().placed).toBeGreaterThan(0);
    // The same content is no news; a change is.
    r.draw({ n: 1 });
    r.draw({ n: 2 });
    expect(r.told).toEqual([{ n: 1 }, { n: 2 }]);
    // What a row says of a region that would go, from what it shows; its host does not move.
    const { placed } = r.counts();
    r.draw(undefined, true);
    expect([r.told.at(-1), r.counts().placed]).toEqual([[{ n: 2 }], placed]);
    r.draw();
    expect([r.told.at(-1), r.host()]).toEqual([undefined, undefined]);
    // A region that shows nothing is not kept.
    r.draw(undefined, true);
    expect(r.host()).toBeUndefined();
  });

  it("draws the same value again in other words", async () => {
    const ctx = { translator: "en" };
    const r = rig(ctx as unknown as ViewContext);
    r.draw({ n: 1 });
    await settle();
    ctx.translator = "de";
    r.draw({ n: 1 });
    r.draw({ n: 1 });
    expect(r.told).toEqual([{ n: 1 }, { n: 1 }]);
  });

  it("keeps the view while the region shows nothing, and gives it the next value", async () => {
    const r = rig();
    r.draw({ n: 1 });
    await settle();
    r.draw();
    expect(r.host()).toBeUndefined();
    r.draw({ n: 3 });
    expect(r.host()).toBeDefined();
    expect(r.told).toEqual([{ n: 1 }, undefined, { n: 3 }]);
    expect(r.counts()).toMatchObject({ loads: 1, destroyed: 0 });
    r.regions.destroy();
    expect(r.counts().destroyed).toBe(1);
  });

  it("holds a place the page's markup promises, until the view is there or nothing shows", async () => {
    let loads = 0;
    let finish = () => {};
    const row: RegionRow<unknown> = {
      name: "held",
      place: "above-code",
      when: (s) => (s as unknown as { v?: unknown }).v,
      holds: (s) => (s as unknown as { promised?: boolean }).promised === true,
      part: "its-part",
      load: () => {
        loads++;
        return new Promise((resolve) => {
          finish = () => resolve(() => ({ update() {}, destroy() {} }));
        });
      },
    };
    const regions = createRegions(["above-code"], {} as ViewContext, () => {}, [row]);
    const draw = (s: object) =>
      regions.draw(regions.pick(s as unknown as PlaygroundSnapshot, { output: undefined }));
    const host = () => regions.hosts("above-code")[0] as unknown as FakeElement | undefined;
    draw({ promised: true });
    expect(host()?.hasAttribute("data-held")).toBe(true);
    // A site places it by its part before the view is there; then the view's own element has that part.
    expect(host()?.getAttribute("part")).toBe("its-part");
    // The chunk loads beside what the value waits for, and once; the place stays held until it is there.
    expect(loads).toBe(1);
    draw({ promised: false, v: 1 });
    expect(loads).toBe(1);
    expect(host()?.hasAttribute("data-held")).toBe(true);
    finish();
    await settle();
    expect(host()?.hasAttribute("data-held")).toBe(false);
    expect(host()?.hasAttribute("part")).toBe(false);
    // The value is there first: the place is held for the view as well (D182).
    const first = createRegions(["above-code"], {} as ViewContext, () => {}, [row]);
    first.draw(first.pick({ v: 1 } as unknown as PlaygroundSnapshot, { output: undefined }));
    expect(first.hosts("above-code")).toHaveLength(1);
    // One that comes later without a promise, as a hint the reader opens: no place before its view.
    const later = createRegions(["above-code"], {} as ViewContext, () => {}, [row]);
    later.draw(later.pick({} as unknown as PlaygroundSnapshot, { output: undefined }));
    later.draw(later.pick({ v: 1 } as unknown as PlaygroundSnapshot, { output: undefined }));
    expect(later.hosts("above-code")).toHaveLength(0);
    // A promise the snapshot does not keep: the place goes.
    const other = createRegions(["above-code"], {} as ViewContext, () => {}, [row]);
    other.draw(other.pick({ promised: true } as unknown as PlaygroundSnapshot, { output: "x" }));
    expect(other.hosts("above-code")).toHaveLength(1);
    other.draw(other.pick({} as unknown as PlaygroundSnapshot, { output: "x" }));
    expect(other.hosts("above-code")).toHaveLength(0);
  });

  it("makes no view once destroyed", async () => {
    const r = rig();
    r.draw({ n: 1 });
    r.regions.destroy();
    await settle();
    expect(r.told).toEqual([]);
  });
});
