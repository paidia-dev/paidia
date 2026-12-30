import { afterEach, describe, expect, it, vi } from "vitest";
import { wasmFrame as frame } from "../sandbox/renderers/page.ts";
import { SWITCHES } from "../sandbox/index.ts";
import type { Switch } from "../sandbox/switch.ts";
import { configure } from "./config.ts";

// The switches are the real ones; what a page downloads for them is not.
vi.mock("../sandbox/network/page.ts", () => ({
  page: async () => ({ launcher: () => async () => ({ started: true }) }),
}));
vi.mock("../sandbox/autorun/page.ts", () => ({
  page: () => ({ autorun: { permits: () => true, enlist: () => () => {} } }),
}));

vi.mock("../sandbox/threads/page.ts", () => ({
  page: () => ({ isolated: async (policy: string) => ({ isolated: policy }) }),
}));

const {
  autorunGate,
  framesReachOut,
  isolationRefused,
  networkHooks,
  openIsolated,
  rendererAllowed,
} = await import("./switches.ts");
const host = {} as never;

afterEach(() =>
  configure({
    sandbox: { network: [], renderers: "built-in", autorun: "marked", threads: "auto" },
  }),
);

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

  it("answers for the value the page has now, not for one it narrowed", async () => {
    configure({ sandbox: { renderers: "package" } });
    expect(await rendererAllowed("other")).toBe(true);
    configure({ sandbox: { renderers: ["package"] } });
    expect(await rendererAllowed("other")).toBe(false);
  });

  it("never answers with what a switch of another list gave for the same key and value", async () => {
    configure({ sandbox: { renderers: ["twin"] } });
    const list = (SWITCHES as readonly Switch<unknown>[]).map((s) =>
      s.rules.hook === "renderer"
        ? {
            ...s,
            load: async () => ({
              page: () => ({ renderer: { allows: () => false, wasmFrame: () => frame } }),
            }),
          }
        : s,
    );
    await networkHooks(host, list);
    expect(await rendererAllowed("twin")).toBe(true);
  });

  it("loads the autorun rules for a marked playground, and none when the site turned autorun off (D123)", async () => {
    expect((await autorunGate(host))?.permits).toBeTypeOf("function");
    configure({ sandbox: { autorun: "off" } });
    expect(await autorunGate(host)).toBeUndefined();
  });

  it("opens an isolated frame by default, and none with threads off or a network list, naming the switch (D160)", async () => {
    expect([isolationRefused(), framesReachOut()]).toEqual([undefined, false]);
    expect(await openIsolated(host, "wasm")).toEqual({ isolated: "wasm" });
    for (const [sandbox, reason, reach] of [
      [{ threads: "off" }, /sandbox\.threads is off/, false],
      [
        { threads: "auto", network: ["https://api.example.org"] },
        /sandbox\.network is .*api\.example/,
        true,
      ],
    ] as const) {
      configure({ sandbox: { network: [], ...sandbox } });
      expect(isolationRefused()).toMatch(reason);
      expect(framesReachOut()).toBe(reach);
      await expect(openIsolated(host, "wasm")).rejects.toThrow(reason);
    }
  });

  it("fails the start when a switch's chunk does not load, and tries again at the next", async () => {
    configure({ sandbox: { network: ["https://api.example.org"] } });
    let fail = true;
    const switches = (SWITCHES as readonly Switch<unknown>[]).map((s) => ({
      ...s,
      load: () => (fail ? Promise.reject(new Error("the chunk did not load")) : s.load()),
    }));
    await expect(networkHooks(host, switches)).rejects.toMatchObject({
      code: "network",
      message: expect.stringMatching(/"network" did not load.*chunk did not load/),
    });
    fail = false;
    expect((await networkHooks(host, switches)).launcher).toBeTypeOf("function");
  });
});
