import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineState } from "../kernel/engine.ts";
import { configure } from "../kernel/index.ts";
import type { Manifest } from "../protocol/index.ts";
import { createPlayground, type Playground } from "./facade.ts";
import type { FeatureHost } from "./model/feature.ts";
import type { Model } from "./model/model.ts";
import { fakeLanguage, fakeRegistry } from "./kernel-fake.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const playgrounds: Playground[] = [];
afterEach(() => {
  for (const pg of playgrounds.splice(0)) pg.dispose();
  for (const key of ["autorun", "share", "readOnly", "storage", "storageKey", "live"])
    delete (Object.prototype as Record<string, unknown>)[key];
});

let rigs = 0;
/** A playground of the core's facade over an engine that is never asked anything; the facade is the model. */
function playground(language = "toy"): Playground & Model {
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
  const pg = createPlayground({ language, code: "a", scope });
  playgrounds.push(pg);
  return pg as Playground & Model;
}

describe("the site's features (D124, D137)", () => {
  it("install where their when() says yes; one that fails is said in the console and stops no other", async () => {
    const feature = (name: string) => ({ name, install: () => ({ name }) });
    const yes = () => true;
    configure({
      features: {
        "acme.ok": { when: yes, load: async () => ({ default: feature("acme.ok") }) },
        "acme.elsewhere": {
          when: ({ language }) => language === "other",
          load: async () => feature("acme.elsewhere"),
        },
        "acme.throws": {
          when: () => {
            throw new Error("when");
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
      "the feature acme.misnamed did not load:",
      "the feature acme.throws: when() threw:",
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
          when: () => true,
          load: async () => ({
            name: "acme.options",
            install: (host: FeatureHost) => {
              seen = host.options() as Readonly<Record<string, unknown>>;
              return {};
            },
          }),
        },
      },
    });
    const proto = Object.prototype as Record<string, unknown>;
    proto["autorun"] = { near: {}, hash: "x" };
    proto["share"] = "a";
    proto["readOnly"] = true;
    const pg = playground();
    await pg.ready;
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
});
