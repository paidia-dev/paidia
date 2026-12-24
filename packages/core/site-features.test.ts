import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineState } from "../kernel/engine.ts";
import { configure } from "../kernel/index.ts";
import type { Manifest } from "../protocol/index.ts";
import { createPlayground, type PlaygroundModel } from "./facade.ts";
import type { FeatureHost } from "./model/feature.ts";
import type { PlaygroundOptions } from "./model/types.ts";
import type { FeatureDeclarations, Placement } from "../kernel/index.ts";
import type { ModelCore } from "./model/model.ts";
import { fakeLanguage, fakeRegistry } from "./kernel-fake.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const playgrounds: PlaygroundModel[] = [];
afterEach(() => {
  for (const pg of playgrounds.splice(0)) pg.dispose();
  for (const key of [
    "autorun",
    "share",
    "readOnly",
    "storage",
    "storageKey",
    "live",
    "option",
    "manifest",
    "placement",
  ])
    delete (Object.prototype as Record<string, unknown>)[key];
});

let rigs = 0;
/** A playground of the core's facade over an engine that is never asked anything; the facade is the model. */
function playground(
  language = "toy",
  more: Omit<PlaygroundOptions, "language"> = {},
): PlaygroundModel & ModelCore {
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
  const scope = `site-${++rigs}`;
  fakes.set(
    scope,
    fakeRegistry(async () => fakeLanguage({ manifest, engine })),
  );
  const pg = createPlayground({ language, code: "a", scope, ...more });
  playgrounds.push(pg);
  return pg as PlaygroundModel & ModelCore;
}

describe("the site's features (D124, D137)", () => {
  it("install where their when() says yes; one that fails is said in the console and stops no other", async () => {
    const feature = (name: string) => ({ name, install: () => ({ name }) });
    const yes = { option: () => true };
    configure({
      features: {
        "acme.ok": { when: yes, load: async () => ({ default: feature("acme.ok") }) },
        "acme.elsewhere": {
          when: { option: ({ language }) => language === "other" },
          load: async () => feature("acme.elsewhere"),
        },
        "acme.throws": {
          when: {
            option: () => {
              throw new Error("when");
            },
          },
          load: async () => feature("acme.throws"),
        },
        "acme.misnamed": { when: yes, load: async () => feature("acme.other") },
      },
    });
    configure({
      features: {
        "acme.named": { when: yes, load: async () => ({ feature: feature("acme.named") }) },
      },
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const pg = playground();
    await pg.ready;
    const said = error.mock.calls.map((c) => String(c[0]));
    error.mockRestore();
    const installed = ["acme.ok", "acme.named", "acme.elsewhere", "acme.throws", "acme.misnamed"];
    expect(installed.filter((name) => pg.installed(name as never) !== undefined)).toEqual([
      "acme.ok",
      "acme.named",
    ]);
    expect(said.toSorted()).toEqual([
      `Error: the feature "acme.misnamed" was not installed: load() must give a Feature named "acme.misnamed" (as its default export or as \`feature\`)`,
      'Error: the feature "acme.throws" failed in when: when',
    ]);
    // A site's feature, loaded by its row, gives its API by name.
    expect(await pg.feature("acme.ok" as never)).toEqual({ name: "acme.ok" });
    // And one its when() said no to loads when asked.
    expect(await pg.feature("acme.elsewhere" as never)).toEqual({ name: "acme.elsewhere" });
  });

  it("reads a playground's options by its own keys only, once: nothing on Object.prototype is an option", async () => {
    let seen: Readonly<Record<string, unknown>> | undefined;
    configure({
      features: {
        "acme.options": {
          when: { option: () => true },
          load: async () => ({
            name: "acme.options",
            install: (host: FeatureHost) => {
              seen = host.options() as Readonly<Record<string, unknown>>;
              return {};
            },
          }),
        },
        "acme.unconditioned": {
          load: async () => ({ name: "acme.unconditioned", install: () => ({}) }),
        },
      },
    });
    const proto = Object.prototype as Record<string, unknown>;
    proto["autorun"] = { near: {}, hash: "x" };
    proto["share"] = true;
    proto["readOnly"] = true;
    // Nor a condition of a row (D153): a built-in one, or a site's feature that declares none.
    const condition = vi.fn(() => true);
    for (const key of ["option", "manifest", "placement"]) proto[key] = condition;
    const pg = playground();
    await pg.ready;
    expect(condition).not.toHaveBeenCalled();
    for (const name of ["acme.unconditioned", "diff", "examples"])
      expect([name, pg.installed(name as never) !== undefined]).toEqual([name, false]);
    expect(pg.installed("autorun" as never) !== undefined).toBe(false);
    expect(pg.installed("share" as never) !== undefined).toBe(false);
    expect(pg.installed("acme.options" as never) !== undefined).toBe(true);
    expect(pg.readOnly).toBe(false);
    expect(Object.getPrototypeOf(seen)).toBe(null);
    expect(seen?.["autorun"]).toBeUndefined();
    // Nor is one a change that `update()` takes.
    proto["storage"] = "local";
    proto["storageKey"] = "k";
    proto["live"] = "all";
    const live = pg.live;
    pg.update({ label: "a" });
    await pg.whenInstalled();
    expect(pg.installed("storage" as never) !== undefined).toBe(false);
    expect(pg.live).toBe(live);
  });

  it("decide on the facts a built-in row has, frozen: the manifest and the placement once connected", async () => {
    const seen: [Placement, FeatureDeclarations][] = [];
    configure({
      features: {
        "acme.toy": {
          when: { manifest: (manifest) => manifest.id === "toy" },
          load: async () => ({ name: "acme.toy", install: () => ({}) }),
        },
        "acme.elsewhere-pkg": {
          when: { manifest: (manifest) => manifest.id === "other" },
          load: async () => ({ name: "acme.elsewhere-pkg", install: () => ({}) }),
        },
        "acme.placed": {
          when: {
            placement: (placement, declared) => {
              seen.push([placement, declared]);
              return placement.variant === 0;
            },
          },
          load: async () => ({ name: "acme.placed", install: () => ({}) }),
        },
      },
    });
    // Live objects among the options: an element, the element autorun is near, a model it builds on.
    const element = { getAttributeNames: () => ["data-acme"], getAttribute: () => "on" };
    const near = { nodeType: 1 } as unknown as Element;
    const cell = playground("toy", { id: "first" });
    const pg = playground("toy", {
      element,
      autorun: { near, code: "a" },
      dependsOn: [cell, "second"],
      editorExtensions: [],
    });
    await pg.ready;
    await pg.whenInstalled();
    const loaded = ["acme.toy", "acme.elsewhere-pkg", "acme.placed"].filter(
      (name) => pg.installed(name as never) !== undefined,
    );
    expect(loaded).toEqual(["acme.toy", "acme.placed"]);
    const [placement, declared] = seen.find(([, d]) => d.options["id"] === undefined) ?? [];
    // Plain data, frozen to its leaves: no element, model or cell table, nothing a condition can change.
    expect(declared?.options).toEqual({
      language: "toy",
      code: "a",
      scope: expect.any(String),
      autorun: { code: "a" },
      dependsOn: ["first", "second"],
    });
    expect(declared?.attributes).toEqual(new Map([["data-acme", "on"]]));
    expect(
      [placement, placement?.lacks, declared, declared?.options["autorun"]].map(Object.isFrozen),
    ).toEqual([true, true, true, true]);
  });

  it("leave the package loaded while one the manifest asks for is still loading", async () => {
    // Settled only at the end: the site's table outlives this test.
    let fail!: (error: Error) => void;
    const stuck = new Promise<never>((_, reject) => (fail = reject));
    configure({
      features: {
        "acme.stuck": {
          when: { manifest: (manifest) => manifest.id === "toy" },
          load: () => stuck,
        },
      },
    });
    const pg = playground("toy");
    await vi.waitFor(() => expect(pg.state.package).toBe("loaded"));
    expect(pg.installed("acme.stuck" as never)).toBeUndefined();
    fail(new Error("the test is over"));
    await pg.ready.catch(() => {});
  });

  it("load for a playground made in script that names them, and a name the site did not register is a TypeError", async () => {
    configure({
      features: {
        "acme.asked": { load: async () => ({ name: "acme.asked", install: () => ({}) }) },
      },
    });
    const pg = playground("toy", { features: ["acme.asked"] });
    await pg.ready;
    expect(pg.installed("acme.asked" as never) !== undefined).toBe(true);
    // Nothing names it here, and it has no condition: it waits until asked.
    const other = playground();
    await other.ready;
    expect(other.installed("acme.asked" as never) !== undefined).toBe(false);
    expect(() => playground("toy", { features: ["acme.asked", "acme.unknown"] })).toThrow(
      new TypeError(
        'createPlayground({ features }): "acme.unknown" is no feature the site registered with configure({ features })',
      ),
    );
    expect(() => playground("toy", { features: "acme.asked" as never })).toThrow(
      /createPlayground\(\{ features \}\): expected an array/,
    );
  });
});
