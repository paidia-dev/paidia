/** The reader's settings (docs/plan.md D191): who follows a choice, and what is kept of it. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PlaygroundOptions } from "./model/types.ts";

/** A page of its own: the settings chosen on another are gone, what the browser keeps is not. */
async function visit() {
  vi.resetModules();
  const { createModel } = await import("./model/model.ts");
  const { control, loadControl } = await import("./controls/index.ts");
  const { configure } = await import("../kernel/index.ts");
  const { createTranslator } = await import("./i18n.ts");
  await loadControl("wrap");
  const t = createTranslator("en");
  const make = (options: Omit<PlaygroundOptions, "language"> = {}) => {
    const model = createModel({ language: "echo", ...options });
    // No package is there to load.
    model.ready.catch(() => {});
    const press = (name: string) => control(model, name).press();
    const pressed = (name: string) => control(model, name).state(t).pressed;
    const now = () => [model.snapshot.keymap, model.snapshot.wrap];
    return { model, press, pressed, now };
  };
  return { make, configure };
}

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

test("a choice holds for every playground of the page and at the next visit, whatever the page says", async () => {
  const { make } = await visit();
  const [a, b] = [make({ keymap: "vim" }), make({ wrap: true })];
  expect([a.now(), b.now()]).toEqual([
    ["vim", false],
    [undefined, true],
  ]);
  expect(kept.size).toBe(0);
  await a.press("keymap");
  await a.press("wrap");
  await b.press("wrap");
  expect([a.now(), b.now(), make({ keymap: "vim", wrap: true }).now()]).toEqual([
    ["default", false],
    ["default", false],
    ["default", false],
  ]);
  expect([...kept]).toEqual([["paidia:settings", '{"keymap":"default","wrap":false}']]);
  // What the page changes is of one playground, and is not kept.
  a.model.update({ keymap: "vim" });
  a.model.update({ wrap: true });
  expect([a.pressed("keymap"), a.pressed("wrap"), ...b.now()]).toEqual([
    true,
    true,
    "default",
    false,
  ]);
  b.model.dispose();
  await a.press("wrap");
  await a.press("wrap");
  expect(b.now()).toEqual(["default", false]);
  expect((await visit()).make({ keymap: "vim" }).now()).toEqual(["default", true]);
});

test("what is kept is read as foreign data: a value that is no setting's, and any other key, is left out", async () => {
  kept.set("paidia:settings", '{"keymap":"emacs","wrap":true,"code":"x","readOnly":true}');
  const { model } = (await visit()).make({ keymap: "vim" });
  expect(model.snapshot).toMatchObject({ keymap: "vim", wrap: true, code: "", readOnly: false });
  for (const broken of ["{", "null", "[]", "5"]) {
    kept.set("paidia:settings", broken);
    expect((await visit()).make().now()).toEqual([undefined, false]);
  }
  // A browser that refuses the page its storage.
  vi.stubGlobal("localStorage", undefined);
  const a = (await visit()).make();
  await a.press("wrap");
  expect(a.now()).toEqual([undefined, true]);
});

test("configure({ rememberSettings: false }) and ?pg-storage=off neither write nor read", async () => {
  const before = '{"wrap":true}';
  for (const off of ["configure", "address"]) {
    kept.set("paidia:settings", before);
    const { make, configure } = await visit();
    if (off === "configure") configure({ rememberSettings: false });
    else vi.stubGlobal("location", { ...globalThis.location, search: "?pg-storage=off" });
    const [a, b] = [make(), make()];
    expect(a.now()).toEqual([undefined, false]);
    await a.press("keymap");
    expect([a.now(), b.now()]).toEqual([
      ["vim", false],
      ["vim", false],
    ]);
    expect([...kept.values()]).toEqual([before]);
  }
});
