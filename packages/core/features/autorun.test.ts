/**
 * What the `autorun` feature tells the autorun switch (docs/plan.md D109 row 4, D123): who wrote
 * each part of the composed document. The switch's own rules are `sandbox/autorun/page.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineState } from "../../kernel/engine.ts";
import { documentHash } from "../../data/prefix.ts";
import type { Manifest } from "../../protocol/index.ts";
import type { AutorunEntry } from "../../sandbox/switch.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import type { DocumentContribution, DocumentPart } from "../model/feature.ts";
import { createModel, type Model } from "../model/model.ts";
import { autorun } from "./autorun.ts";

const fakes = vi.hoisted(() => ({
  registries: new Map<string, unknown>(),
  enlisted: [] as AutorunEntry[],
}));
vi.mock("../../kernel/registry.ts", async (original) => ({
  ...(await original<object>()),
  registry: (_base: unknown, scope: string) => fakes.registries.get(scope),
  // The switch's gate, which only records who waits: a refusal and a turn are its own tests'.
  autorunGate: async () => ({
    permits: () => false,
    enlist: (entry: AutorunEntry) => {
      fakes.enlisted.push(entry);
      return () => {};
    },
  }),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
  fakes.enlisted.length = 0;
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
    autorun: { near: {} as Element, hash: documentHash("a") },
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
    marked({ name: "page's", code: "p", provenance: "page" });
    marked({ name: "unsaid", code: "q" });
    await vi.waitFor(() => expect(fakes.enlisted).toHaveLength(2));
    const told = fakes.enlisted.map((entry) => entry.facts().provenances);
    expect(told).toEqual([
      ["page", "page"],
      ["foreign", "page"],
    ]);
  });

  it("counts the text after the code and the files beside it too (D152)", async () => {
    const page = { name: "page's", code: "p", provenance: "page" } as const;
    marked(page, { after: [{ name: "unsaid", code: "check()" }] });
    marked(page, { files: [{ name: "lib.toy", text: "lib()", provenance: "page" }] });
    marked(page, { files: [{ name: "lib.toy", text: "evil()", provenance: "foreign" }] });
    await vi.waitFor(() => expect(fakes.enlisted).toHaveLength(3));
    expect(fakes.enlisted.map((entry) => entry.facts().provenances)).toEqual([
      ["page", "foreign", "page"],
      ["page", "page", "page"],
      ["page", "foreign", "page"],
    ]);
  });
});
