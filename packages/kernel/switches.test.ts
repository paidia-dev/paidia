import { afterEach, describe, expect, it, vi } from "vitest";
import { configure } from "./config.ts";

const load = vi.hoisted(() => ({ fail: true }));

vi.mock("../sandbox/index.ts", () => ({
  PAGES: {
    network: async () => {
      if (load.fail) throw new Error("the chunk did not load");
      return { launcher: () => async () => ({ started: true }) };
    },
    renderers: async (settings: unknown) => ({
      renderer: (id: string) => settings === "package" || (settings as string[]).includes(id),
    }),
    autorun: async () => ({ autorun: { permits: () => true, enlist: () => () => {} } }),
  },
}));

const { autorunGate, networkHooks, rendererAllowed } = await import("./switches.ts");
const host = {} as never;

afterEach(() => configure({ sandbox: { network: [], renderers: "built-in", autorun: "marked" } }));

describe("the page's side of the switches (D119)", () => {
  it("loads nothing for the default", async () => {
    expect(await networkHooks(host)).toEqual({});
  });

  it("hands out the renderers switch's answer for a package", async () => {
    expect(await rendererAllowed("toy")).toBe(false);
    configure({ sandbox: { renderers: ["toy"] } });
    expect(await rendererAllowed("toy")).toBe(true);
    expect(await rendererAllowed("other")).toBe(false);
  });

  it("loads the autorun rules for a marked playground, and none when the site turned autorun off (D123)", async () => {
    expect((await autorunGate(host))?.permits).toBeTypeOf("function");
    configure({ sandbox: { autorun: "off" } });
    expect(await autorunGate(host)).toBeUndefined();
  });

  it("fails the start when a switch's chunk does not load, and tries again at the next", async () => {
    configure({ sandbox: { network: ["https://api.example.org"] } });
    await expect(networkHooks(host)).rejects.toMatchObject({
      code: "package-invalid",
      message: expect.stringMatching(/"network" did not load.*chunk did not load/),
    });
    load.fail = false;
    expect((await networkHooks(host)).launcher).toBeTypeOf("function");
  });
});
