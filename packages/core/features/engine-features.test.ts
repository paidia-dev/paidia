/**
 * The features that talk to an engine, each alone on the model core (docs/plan.md D117), over
 * the echo fixture's worker started under Node (`node-rig.ts`): the language server's queries,
 * and a cell that builds on another.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cells } from "../cells.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import { createModel, type Model } from "../model/model.ts";
import type { CellsKeys, LspKeys, PlaygroundOptions } from "../model/types.ts";
import type { Feature } from "../model/feature.ts";
import { cells } from "./cells.ts";
import { lsp } from "./lsp.ts";
import { echoLanguage } from "./node-rig.ts";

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
  const scope = `engine-${++scopes}`;
  const language = echoLanguage();
  fakes.set(
    scope,
    fakeRegistry(() => language),
  );
  const model = createModel({ ...options, language: "echo", scope });
  models.push(model);
  return model;
}

describe("the lsp feature over a real worker", () => {
  it("answers the server's hover, completion and diagnostics", async () => {
    const model = echoModel({ code: "abc" });
    const server = model.use(lsp);
    await model.activate();
    await vi.waitFor(() => expect(model.snapshot.state.server).toBe("ready"), { timeout: 10000 });
    expect((await server.hover(1))?.text).toContain("3 characters");
    expect((await server.complete(0)).map((c) => c.label)).toContain("shout");
    model.loadText("fine\n!wrong");
    await server.diagnosticsSettled();
    expect((model.snapshot as unknown as LspKeys).diagnostics.length).toBeGreaterThan(0);
  }, 30000);
});

describe("the cells feature over a real worker", () => {
  it("puts the cells it builds on before its own code, in one document", async () => {
    const registry = new Cells();
    const defs = echoModel({ id: "defs", code: 'echo "defs"', cells: registry });
    defs.use(cells);
    const user = echoModel({
      id: "user",
      code: 'echo "user"',
      cells: registry,
      dependsOn: ["defs"],
    });
    user.use(cells);
    expect((user.snapshot as unknown as CellsKeys).uses).toEqual([{ id: "defs", label: "defs" }]);
    const done = await user.run("run");
    const text = JSON.stringify(done.outputs["run"]?.items);
    expect(text.indexOf("defs")).toBeGreaterThan(-1);
    expect(text.indexOf("defs")).toBeLessThan(text.indexOf("user"));
  }, 30000);

  it("says a missing dependency fails the run, and what the snapshot shows", async () => {
    const user = echoModel({
      id: "u",
      code: 'echo "u"',
      cells: new Cells(),
      dependsOn: ["nobody"],
    });
    user.use(cells);
    expect((user.snapshot as unknown as CellsKeys).usesError).toMatchObject({
      code: "dependency-missing",
    });
    await expect(user.run("run")).rejects.toMatchObject({ code: "dependency-missing" });
  }, 30000);
});

describe("the composed document's parts on the model core", () => {
  const part = (provenance?: "page" | "reader" | "foreign"): Feature => ({
    name: `acme.part${provenance ?? ""}`,
    install: (host) =>
      host.document(() => ({
        before: [{ code: 'echo "before"', ...(provenance ? { provenance } : {}) }],
      })),
  });

  it("takes a part that does not say who wrote it for foreign: the site's own call is refused", async () => {
    const model = echoModel({ code: 'echo "own"' });
    model.use(part());
    await expect(model.run("run")).rejects.toMatchObject({ code: "foreign-code" });
  }, 30000);

  it("runs a part the page wrote with the model's own code after it", async () => {
    const model = echoModel({ code: 'echo "own"' });
    model.use(part("page"));
    const done = await model.run("run");
    const text = JSON.stringify(done.outputs["run"]?.items);
    expect(text.indexOf("before")).toBeLessThan(text.indexOf("own"));
  }, 30000);
});
