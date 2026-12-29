/**
 * What a reader typed is never lost without a word (docs/plan.md D246): a store that does not answer, two tabs
 * with one key, a link that cannot be opened, and one that the page's address gets while the page is open (D270). In which order the store hears what is in
 * `../model/model.test.ts`; that a page that is left keeps the last edit in three browsers is in `tests/kept.spec.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { fakeRegistry, noStorage } from "../kernel-fake.ts";
import type { Model } from "../facade.ts";
import { createModel } from "../model/model.ts";
import type { PlaygroundOptions } from "../model/types.ts";
import { applyTextChanges } from "../changes.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import {
  Conflict,
  encodeProgram,
  type Program,
  type ProgramStorage,
  webStorage,
} from "../storage.ts";
import { echoLanguage } from "./node-rig.ts";
import { input } from "./input.ts";
import { share } from "./share.ts";
import { storage } from "./stored.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: Model[] = [];
let warned: string[] = [];
beforeEach(() => {
  warned = [];
  vi.spyOn(console, "warn").mockImplementation((text: string) => void warned.push(text));
});
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
  vi.unstubAllGlobals();
});

let scopes = 0;
/** A playground that shows the page's `a`, or what is kept, and somebody who types in it. */
async function open({
  key = "k",
  ...options
}: Partial<PlaygroundOptions> & { key?: string | null }) {
  const scope = `stored-${++scopes}`;
  fakes.set(
    scope,
    fakeRegistry(() => echoLanguage()),
  );
  const model = createModel({
    code: "a",
    locale: "en",
    ...(key === null ? {} : { storageKey: key }),
    ...options,
    language: "echo",
    scope,
  });
  models.push(model);
  if (options.inputs) model.use(input);
  const api = model.use(storage);
  if (options.id !== undefined) model.use(share);
  let text = "";
  let told: EditorOptions | undefined;
  const editor: Partial<EditorAdapter> = {
    text: () => text,
    selection: () => ({ from: text.length, to: text.length }),
    applyRemote: (changes) => {
      text = applyTextChanges(text, changes);
      told?.onChange?.({ text, remote: true });
    },
    setText: (next) => {
      text = next;
      told?.onChange?.({ text, remote: true });
    },
    destroy: () => {},
  };
  await model.ready;
  await model.attach({} as HTMLElement, {
    editor: (given) => {
      told = given;
      text = given.doc;
      return editor as EditorAdapter;
    },
  });
  /** Types at the end; `"\\b"` is the Backspace key. */
  const type = (key: string) => {
    const [insert, taken] = key === "\b" ? ["", 1] : [key, 0];
    const [from, to] = [text.length - taken, text.length];
    text = text.slice(0, from) + insert;
    told?.onLocalChange?.({ changes: [{ from, to, insert }], text, typed: true });
    told?.onChange?.({ text, remote: false });
  };
  return { model, api, type };
}

const program = (text: string, rest: Partial<Program> = {}): Program => ({
  language: "echo",
  files: [{ name: "main", text }],
  ...rest,
});

/** Web Storage over `map`; `refuse` is what each call throws while it is set. */
function local(map = new Map<string, string>()) {
  const its = {
    map,
    refuse: undefined as unknown,
    text: (key = "k") => {
      const kept = map.get(`paidia:${key}`);
      return kept && (JSON.parse(kept) as Program).files[0]?.text;
    },
    store: {
      getItem: (key: string) => {
        if (its.refuse) throw its.refuse;
        return map.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (its.refuse) throw its.refuse;
        map.set(key, value);
      },
      removeItem: (key: string) => {
        if (its.refuse) throw its.refuse;
        map.delete(key);
      },
      key: (i: number) => [...map.keys()][i] ?? null,
      get length() {
        return map.size;
      },
    },
  };
  return its;
}

/** A page with a document, whose events the test sends. */
function page() {
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const window = new EventTarget();
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", window);
  vi.stubGlobal("addEventListener", window.addEventListener.bind(window));
  vi.stubGlobal("removeEventListener", window.removeEventListener.bind(window));
  return {
    show: () => void document.dispatchEvent(new Event("visibilitychange")),
    online: () => void window.dispatchEvent(new Event("online")),
    /** The page's address gets this fragment. */
    go: (hash: string) => {
      vi.stubGlobal("location", { pathname: "/p", search: "", hash });
      window.dispatchEvent(new Event("hashchange"));
    },
  };
}

const quota = new DOMException("the quota has been exceeded", "QuotaExceededError");

describe("a store that does not answer", () => {
  it("is no empty one: the edit waits, nothing is written over, and the page and the console say so", async () => {
    const kept = local(new Map([["paidia:k", JSON.stringify(program("mine"))]]));
    kept.refuse = new Error("the network is down");
    const { model, api, type } = await open({ storage: webStorage({ store: kept.store }) });
    expect(model.code).toBe("a");
    expect(model.state.notKept).toBe("failed");
    type("b");
    await api.flush();
    expect(model.code).toBe("ab");
    expect(warned).toEqual(["paidia: the edits of k are not kept: the network is down"]);
    // It answers again: the program it holds is one that this page never showed.
    kept.refuse = undefined;
    await api.flush();
    expect(kept.text()).toBe("mine");
    expect(model.state.notKept).toBe("conflict");
  });

  it("gets the edit once it takes one again: at the next edit, or when the browser is online", async () => {
    const its = page();
    const kept = local();
    const { model, api, type } = await open({ storage: webStorage({ store: kept.store }) });
    kept.refuse = quota;
    type("b");
    await api.flush();
    expect(model.state.notKept).toBe("failed");
    expect(warned).toEqual([expect.stringMatching(/quota/)]);
    kept.refuse = undefined;
    its.online();
    await vi.waitFor(() => expect(kept.text()).toBe("ab"));
    expect(model.state.notKept).toBeUndefined();
  });

  it("that the browser does not give is told from the first edit on, and `flush()` settles", async () => {
    page();
    const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    onTestFinished(() => {
      if (before) Object.defineProperty(globalThis, "localStorage", before);
      else Reflect.deleteProperty(globalThis, "localStorage");
    });
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get: () => {
        throw new DOMException("access is denied", "SecurityError");
      },
    });
    const { model, api, type } = await open({ storage: "local" });
    expect(model.state.notKept).toBeUndefined();
    type("b");
    await api.flush();
    expect(model.state.notKept).toBe("failed");
    expect(model.code).toBe("ab");
  });
});

describe("a program of another language under the key", () => {
  it("is not written over", async () => {
    const kept = local(
      new Map([["paidia:k", JSON.stringify({ ...program("mine"), language: "other" })]]),
    );
    const { model, api, type } = await open({ storage: webStorage({ store: kept.store }) });
    type("b");
    await api.flush();
    expect(kept.text()).toBe("mine");
    expect(model.state.notKept).toBe("conflict");
  });
});

describe("two tabs with one key", () => {
  const tabs = async () => {
    const kept = local();
    const its = page();
    const tab = () => open({ storage: webStorage({ store: kept.store }) });
    return { kept, its, one: await tab(), two: await tab() };
  };

  it("show the newer text where nobody typed since", async () => {
    const { its, one, two } = await tabs();
    one.type("b");
    await one.api.flush();
    its.show();
    await vi.waitFor(() => expect(two.model.code).toBe("ab"));
    // And back: the first one changed nothing since either.
    two.type("c");
    await two.api.flush();
    its.show();
    await vi.waitFor(() => expect(one.model.code).toBe("abc"));
    expect(one.model.state.notKept).toBeUndefined();
  });

  it("are no reason to miss what is kept, where the page is shown before it was looked up", async () => {
    const its = page();
    const kept = local(new Map([["paidia:k", JSON.stringify(program("mine"))]]));
    const { store } = kept;
    const opened = open({
      storage: {
        ...webStorage({ store }),
        load: async (key) => {
          its.show();
          return webStorage({ store }).load(key);
        },
      },
    });
    its.show();
    const { model } = await opened;
    await vi.waitFor(() => expect(model.code).toBe("mine"));
  });

  it("write over nothing where both typed: the reader keeps one, or looks at the other first", async () => {
    const { kept, one, two } = await tabs();
    one.type("1");
    await one.api.flush();
    two.type("2");
    await two.api.flush();
    expect(kept.text()).toBe("a1");
    expect(two.model.state.notKept).toBe("conflict");
    expect(await two.api.showOther()).toBe(true);
    expect(two.model.code).toBe("a1");
    // The question stays, and showing the other again is the way back.
    expect(two.model.state.notKept).toBe("conflict");
    expect(await two.api.showOther()).toBe(true);
    expect(two.model.code).toBe("a2");
    await two.api.keepThis();
    expect(kept.text()).toBe("a2");
    expect(two.model.state.notKept).toBeUndefined();
    expect(await two.api.showOther()).toBe(false);
  });

  it("leave a foreign program foreign when it is shown, whatever the store says of others (D115)", async () => {
    const entries = new Map<string, Program>();
    const store: ProgramStorage = {
      ...noStorage(),
      load: async (key) => entries.get(key),
      save: async (key = "", saved) => {
        entries.set(key, saved);
        return { key, updated: "" };
      },
    };
    const { model, api, type } = await open({ storage: store });
    entries.set("k", program("theirs"));
    // Another text than the tests above, whose stores do not say who wrote it.
    type("z");
    await api.flush();
    expect(model.provenance).toBe("reader");
    await api.showOther();
    expect(model.code).toBe("theirs");
    expect(model.provenance).toBe("foreign");
    await api.showOther();
    expect(model.provenance).toBe("reader");
  });
});

/** A store that writes the code and the input it is given as `changed` does, with versions or without. */
function rewriting(changed: (saved: Program) => Program, versions: boolean): ProgramStorage {
  let held: (Program & { version?: string }) | undefined;
  let last = 0;
  return {
    ...noStorage(),
    load: async () => held,
    save: async (key = "", saved, expected) => {
      if (versions && held && expected !== held.version) throw new Conflict(key);
      const version = versions ? { version: `${++last}` } : {};
      held = { ...changed(saved), ...version };
      return { key, updated: "", ...version };
    },
  };
}

describe("what the store gives back of this page's own save", () => {
  const text = (change: (text: string) => string) => (saved: Program) => ({
    ...saved,
    files: saved.files.map((file) => ({ ...file, text: change(file.text) })),
  });
  const backwards = (value: unknown): unknown =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value)
            .reverse()
            .map(([key, inner]) => [key, backwards(inner)]),
        )
      : value;
  const ways: Record<string, (saved: Program) => Program> = {
    "other line ends": text((its) => its.replaceAll("\n", "\r\n")),
    "no space at the end": text((its) => its.trimEnd()),
    "its keys in another order": (saved) => ({ ...saved, input: backwards(saved.input) }),
    "no input": ({ input: _, ...saved }) => saved,
  };
  const rows = Object.keys(ways).flatMap((way) => [
    { way, versions: true },
    { way, versions: false },
  ]);

  it.each(rows)("is no news: $way, versions: $versions", async ({ way, versions }) => {
    const its = page();
    const store = rewriting(ways[way] as (typeof ways)[string], versions);
    const load = vi.spyOn(store, "load");
    const { model, api, type } = await open({ storage: store, inputs: true });
    const fields = await model.feature("input");
    const run = model.outputs.find((o) => o.takes?.includes("stdin"))?.id ?? "";
    fields.set(run, { stdin: "my line", options: { zeta: "one", alpha: "two" } });
    const typed = fields.carried();
    expect(typed).toBeDefined();
    type("b\n");
    await api.flush();
    type("c\n");
    await api.flush();
    expect(model.state.notKept).toBeUndefined();
    const asked = load.mock.calls.length;
    its.show();
    await vi.waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(asked));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(model.code).toBe("ab\nc\n");
    expect(model.provenance).toBe("reader");
    expect(fields.carried()).toEqual(typed);
    expect(model.state.notKept).toBeUndefined();
  });

  it("is no reason to miss another tab's: its code comes, and fields that the format cannot keep stay", async () => {
    const its = page();
    const { store } = local();
    const plain = () =>
      webStorage({
        store,
        read: (code) => program(code),
        write: ({ files }) => files[0]?.text ?? "",
      });
    const one = await open({ storage: plain(), inputs: true });
    const two = await open({ storage: plain() });
    const fields = await one.model.feature("input");
    const run = one.model.outputs.find((o) => o.takes?.includes("stdin"))?.id ?? "";
    fields.set(run, { stdin: "my line" });
    one.type("b");
    await one.api.flush();
    its.show();
    await vi.waitFor(() => expect(two.model.code).toBe("ab"));
    two.type("c");
    await two.api.flush();
    its.show();
    await vi.waitFor(() => expect(one.model.code).toBe("abc"));
    expect(fields.carried()).toEqual({ [run]: { stdin: "my line" } });
  });
});

it("says on the console that two playgrounds of one page have one key", async () => {
  const its = page();
  const { store } = local();
  const one = await open({ storage: webStorage({ store }), key: "shared" });
  const two = await open({ storage: webStorage({ store }), key: "shared", code: "z" });
  one.type("1");
  await one.api.flush();
  expect(warned).toEqual([]);
  its.show();
  await vi.waitFor(() => expect(two.model.code).toBe("a1"));
  expect(warned).toEqual([expect.stringMatching(/two playgrounds of this page .* shared/)]);
});

it("removes the entry when the reader's code is the page's again", async () => {
  const kept = local();
  const { api, type } = await open({ storage: webStorage({ store: kept.store }) });
  type("b");
  await api.flush();
  expect(kept.text()).toBe("ab");
  type("\b");
  await api.flush();
  expect(kept.map.size).toBe(0);
});

it("keys the page's address without what only traces where the reader came from", async () => {
  const at = { pathname: "/p", hash: "" };
  const search = "?utm_source=x&b=%20&fbclid=1&a=2&utmost=3";
  vi.stubGlobal("location", { ...at, search });
  const { api } = await open({ key: null, id: "x", storage: noStorage() });
  expect(api.key).toBe("/p?b=%20&a=2&utmost=3#x");
});

describe("a link that cannot be opened", () => {
  it("is told until the reader writes something else", async () => {
    const link = async (hash: string) => {
      vi.stubGlobal("location", { pathname: "/p", search: "", hash });
      return open({ id: "x", share: true, storage: noStorage() });
    };
    const good = await encodeProgram(program("shared"));
    const { model } = await link(`#pg.x=${good}`);
    await vi.waitFor(() => expect(model.code).toBe("shared"));
    expect(model.state.linkFailed).toBeUndefined();
    const { model: broken, type } = await link(`#pg.x=${good.slice(0, -4)}`);
    await vi.waitFor(() => expect(broken.state.linkFailed).toBe(true));
    expect(broken.code).toBe("a");
    expect(warned).toEqual([expect.stringMatching(/link's program .* damaged/)]);
    type("b");
    expect(broken.state.linkFailed).toBeUndefined();
    const other = await encodeProgram({ ...program("x"), language: "other" });
    const { model: foreign } = await link(`#pg.x=${other}`);
    await vi.waitFor(() => expect(foreign.state.linkFailed).toBe(true));
    expect(warned.at(-1)).toMatch(/another language/);
  });
});

describe("a link that the address gets while the page is open (D270)", () => {
  const link = async (text: string, rest?: Partial<Program>) =>
    `#pg.x=${await encodeProgram(program(text, rest))}`;
  /** A playground that opens links, on a page whose address has none yet. */
  const begin = async (options: Partial<PlaygroundOptions> = {}) => {
    const its = page();
    its.go("");
    return { ...its, ...(await open({ id: "x", share: true, storage: noStorage(), ...options })) };
  };

  /** Long enough for a link to be read. */
  const read = () => new Promise((resolve) => setTimeout(resolve, 30));

  it("opens as a stranger's, and the last one counts, also where it comes while one is read", async () => {
    const { model, go, type } = await begin();
    const codes: string[] = [];
    model.subscribe(() => void (codes.at(-1) === model.code || codes.push(model.code)));
    const [one, two] = [await link("one"), await link("two")];
    const { DecompressionStream } = globalThis;
    vi.stubGlobal(
      "DecompressionStream",
      class extends DecompressionStream {
        constructor(format: CompressionFormat) {
          super(format);
          vi.stubGlobal("DecompressionStream", DecompressionStream);
          go(two);
        }
      },
    );
    go(one);
    await vi.waitFor(() => expect(model.code).toBe("two"));
    expect(model.provenance).toBe("foreign");
    go(one);
    await vi.waitFor(() => expect(model.code).toBe("one"));
    // Neither another playground's link nor none at all is one for this, and the reader has had this one.
    type("1");
    for (const hash of ["#top", (await link("other")).replace("pg.x", "pg.y"), one]) go(hash);
    await read();
    expect(model.state.linkWaits).toBeUndefined();
    expect(codes).toEqual(["two", "one", "one1"]);
  });

  it.each<
    [string, Partial<PlaygroundOptions>, (its: Awaited<ReturnType<typeof begin>>) => unknown]
  >([
    ["wrote", {}, ({ type }) => type("b")],
    [
      "typed in a field",
      { inputs: true },
      ({ model }) => model.installed("input")?.set("run", { stdin: "mine" }),
    ],
    [
      "opened",
      { storage: webStorage({ store: local().store }) },
      ({ api }) => api.openKey("example", "e"),
    ],
    [
      "kept on an earlier visit",
      {
        storage: webStorage({
          store: local(new Map([["paidia:k", JSON.stringify(program("kept"))]])).store,
        }),
      },
      ({ model }) => vi.waitFor(() => expect(model.code).toBe("kept")),
    ],
  ])(
    "leaves what the reader %s, says so, and opens after a Reset",
    async (_what, options, work) => {
      const its = await begin(options);
      const { model, go } = its;
      await work(its);
      const { code } = model;
      const shared = await link("shared", { input: { run: { stdin: "theirs" } } });
      go(shared);
      await vi.waitFor(() => expect(model.state.linkWaits).toBe(true));
      expect(model.code).toBe(code);
      // Back to where the address was: it has no other program now.
      go("");
      expect(model.state.linkWaits).toBeUndefined();
      await model.reset();
      go(shared);
      await vi.waitFor(() => expect(model.code).toBe("shared"));
      expect(model.state.linkWaits).toBeUndefined();
    },
  );

  it("asks the store nothing when it is damaged, and leaves the site's own text without a word", async () => {
    const store = { ...noStorage(), load: vi.fn(async () => undefined) };
    const { model, go } = await begin({ storage: store });
    await vi.waitFor(() => expect(store.load).toHaveBeenCalledOnce());
    go((await link("shared")).slice(0, -4));
    await vi.waitFor(() => expect(model.state.linkFailed).toBe(true));
    expect(store.load).toHaveBeenCalledOnce();
    expect(model.code).toBe("a");
    model.loadText("the site's");
    expect(model.state.linkFailed).toBeUndefined();
    go(await link("shared"));
    await read();
    expect([model.code, model.state.linkWaits]).toEqual(["the site's", undefined]);
  });

  it("is ignored where the code is read-only", async () => {
    const { model, go } = await begin({ readOnly: true });
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    go(await link("shared"));
    await vi.waitFor(() => expect(info).toHaveBeenCalledOnce());
    expect([model.code, model.state.linkWaits]).toEqual(["a", undefined]);
  });
});
