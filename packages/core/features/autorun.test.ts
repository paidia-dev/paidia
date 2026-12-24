/**
 * What the `autorun` feature tells the autorun switch (docs/plan.md D109 row 4, D123): who wrote
 * each part of the composed document; and what its run takes, over the echo fixture's worker
 * under Node. The switch's own rules are `sandbox/autorun/page.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { mintAutorun } from "../../kernel/admit.ts";
import type { EngineState } from "../../kernel/engine.ts";
import type { Manifest } from "../../protocol/index.ts";
import type { AutorunEntry } from "../../sandbox/switch.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import type { DocumentContribution, DocumentPart, FilePart } from "../model/feature.ts";
import type { Model } from "../facade.ts";
import { createModel } from "../model/model.ts";
import { autorun } from "./autorun.ts";
import { input } from "./input.ts";
import { echoLanguage } from "./node-rig.ts";

const fakes = vi.hoisted(() => ({
  registries: new Map<string, unknown>(),
  enlisted: [] as AutorunEntry[],
  permits: false,
  /** Told of each entry. */
  heard: () => {},
}));
vi.mock("../../kernel/registry.ts", async (original) => ({
  ...(await original<object>()),
  registry: (_base: unknown, scope: string) => fakes.registries.get(scope),
  // The switch's gate, which only records who waits: a refusal and a turn are its own tests'.
  autorunGate: async () => ({
    permits: () => fakes.permits,
    enlist: (entry: AutorunEntry) => {
      fakes.enlisted.push(entry);
      fakes.heard();
      return () => {};
    },
  }),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
  fakes.enlisted.length = 0;
  fakes.permits = false;
});

/** Resolves once `count` playgrounds wait for their turn, however long a worker takes to start. */
const enlisted = (count: number) =>
  new Promise<void>((resolve) => {
    fakes.heard = () => {
      if (fakes.enlisted.length >= count) resolve();
    };
    fakes.heard();
  });

const manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["run"], variants: [] }],
  outputs: [],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

let rigs = 0;
/** A marked playground whose text is still the markup's, with `part` before its code, and `more`. */
function marked(part: DocumentPart, more: Omit<DocumentContribution, "before"> = {}): Model {
  const engine = {
    state: { kind: "idle" } as EngineState,
    onState: () => () => {},
    downloadOf: () => ({ variant: 0, runtime: "wasm", bytes: 1 }),
    stuck: () => false,
    remoteWorkers: [],
    remote: undefined,
    channel: { send() {}, subscribe() {}, unsubscribe() {} },
    produce: async () => ({ status: "ok", items: [] }),
    action: async () => ({ status: "ok", items: [] }),
    reset: async () => {},
  };
  const scope = `autorun-${++rigs}`;
  fakes.registries.set(
    scope,
    fakeRegistry(async () => fakeLanguage({ manifest, engine })),
  );
  const model = createModel({
    language: "toy",
    code: "a",
    scope,
    autorun: { near: {} as Element, code: "a" },
  });
  models.push(model);
  model.use({
    name: "acme.part",
    install: (host) => void host.document.contribute(() => ({ before: [part], ...more })),
  });
  model.use(autorun);
  return model;
}

describe("the autorun feature", () => {
  it("counts a part before the code that says nobody wrote it as foreign: such a document never runs by itself (D123)", async () => {
    marked({ name: "page's", code: "p", provenance: "site" });
    const later = marked({ name: "unsaid", code: "q" });
    await enlisted(2);
    // The texts whole: a stranger can make another with the short hash of the page's.
    later.code = "b";
    expect(fakes.enlisted.map((entry) => entry.facts())).toEqual([
      { text: "a", original: "a", provenances: ["site", "site"] },
      { text: "b", original: "a", provenances: ["foreign", "site"] },
    ]);
  });

  it("counts the text after the code and the files beside it too (D152)", async () => {
    const page = { name: "page's", code: "p", provenance: "site" } as const;
    marked(page, { after: [{ name: "unsaid", code: "check()" }] });
    marked(page, { files: [{ name: "lib.toy", text: "lib()", provenance: "site" }] });
    marked(page, { files: [{ name: "lib.toy", text: "evil()", provenance: "foreign" }] });
    await enlisted(3);
    expect(fakes.enlisted.map((entry) => entry.facts().provenances)).toEqual([
      ["site", "foreign", "site"],
      ["site", "site", "site"],
      ["site", "foreign", "site"],
    ]);
  });
});

describe("the autorun's run, over a real worker", () => {
  /** A marked playground of the echo fixture, with fields and a file beside the code, and its turn. */
  async function echoMarked(scope: string, during?: FilePart["provenance"]) {
    const language = echoLanguage();
    fakes.registries.set(
      scope,
      fakeRegistry(() => language),
    );
    const code = 'echo "page"';
    const model = createModel({
      language: "echo",
      code,
      scope,
      inputs: true,
      stdin: "page input",
      argv: "page-arg",
      autorun: { near: {} as Element, code },
    });
    models.push(model);
    let provenance: FilePart["provenance"] = "site";
    model.use({
      name: "acme.file",
      install: (host) => {
        const part = host.document.contribute(() => ({
          files: [{ name: "lib.echo", text: "lib", provenance }],
        }));
        // While the run waits for the engine, after the switch weighed it, the file changes hands.
        host.run.beforeRun(() => {
          if (during === undefined) return;
          provenance = during;
          part.invalidate();
        });
      },
    });
    model.use(input);
    model.use(autorun);
    await enlisted(1);
    const [entry] = fakes.enlisted.splice(0);
    return { model, turn: () => (entry as AutorunEntry).start(mintAutorun()) };
  }

  it("takes the page's own stdin and argv and nothing of the fields; a file the reader changes while it waits refuses it, and draws nothing (D123)", async () => {
    fakes.permits = true;
    const typed = await echoMarked("autorun-input");
    // The mode the reader chose would print the text in upper case.
    typed.model
      .installed("input")
      ?.set("run", { stdin: "typed input", argv: "typed-arg", options: { mode: "upper" } });
    await typed.turn();
    const shown = JSON.stringify(typed.model.output("run").items);
    expect(shown).toContain('echo \\"page\\"');
    expect(shown).toContain("page input");
    expect(shown).toContain("page-arg");
    expect(shown).not.toContain("typed");
    // Nobody's act: a Reset can be undone after it as before (D171).
    await typed.model.reset();
    await typed.turn();
    expect(typed.model.output("run").status).toBe("ok");
    expect(typed.model.snapshot.canUndoReset).toBe(true);

    const edited = await echoMarked("autorun-file", "reader");
    // What listens to the run hears it start, and end with nothing (D229); the output is as it was.
    const heard: unknown[] = [];
    edited.model.addEventListener("playground-items", (e) => {
      const { final, status } = (e as CustomEvent<{ final: boolean; status: string }>).detail;
      heard.push({ final, status });
    });
    await edited.turn();
    expect(edited.model.output("run")).toMatchObject({ status: "idle", items: [] });
    expect(edited.model.output("run").error).toBeUndefined();
    expect(heard).toEqual([
      { final: false, status: "running" },
      { final: true, status: "cancelled" },
    ]);
  }, 30000);
});
