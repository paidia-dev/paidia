import { describe, expect, expectTypeOf, it } from "vitest";
import type * as autorunPage from "./autorun/page.ts";
import { autorun } from "./autorun/validate.ts";
import type * as canvasPage from "./canvas/page.ts";
import { canvas } from "./canvas/validate.ts";
import { SWITCHES } from "./index.ts";
import type * as markupPage from "./markup/page.ts";
import { markup } from "./markup/validate.ts";
import type * as networkPage from "./network/page.ts";
import { network } from "./network/validate.ts";
import type * as renderersPage from "./renderers/page.ts";
import { renderers } from "./renderers/validate.ts";
import type * as threadsPage from "./threads/page.ts";
import { threads } from "./threads/validate.ts";
import type { Hook, HookHosts, PageHooks, PageHost, Switch, SwitchPage } from "./switch.ts";

describe("the shape of a switch (D134)", () => {
  it("is closed towards the kernel: what it lends, and where it asks", () => {
    // A member added here is a new extension point of the kernel (.claude/rules/switches.md).
    expectTypeOf<keyof PageHost>().toEqualTypeOf<
      "frameSource" | "openFrame" | "openInlineFrame" | "autorunBy"
    >();
    expectTypeOf<keyof PageHooks>().toEqualTypeOf<
      "markup" | "autorun" | "launcher" | "renderer" | "isolated" | "canvas"
    >();
    expectTypeOf<keyof HookHosts>().toEqualTypeOf<Hook>();
  });

  it("fits the page sides there are", () => {
    expectTypeOf<typeof networkPage>().toExtend<SwitchPage<readonly string[], "launcher">>();
    expectTypeOf<typeof renderersPage>().toExtend<
      SwitchPage<"built-in" | "package" | readonly string[], "renderer">
    >();
    expectTypeOf<typeof markupPage>().toExtend<SwitchPage<"html" | "text", "markup">>();
    expectTypeOf<typeof autorunPage>().toExtend<SwitchPage<"marked" | "off", "autorun">>();
    expectTypeOf<typeof threadsPage>().toExtend<SwitchPage<"auto" | "off", "isolated">>();
    expectTypeOf<typeof canvasPage>().toExtend<SwitchPage<"off" | "on", "canvas">>();

    // What the kernel lends none, or not always, is not there to use.
    expectTypeOf<HookHosts["markup"]>().toBeUndefined();
    expectTypeOf<HookHosts["renderer"]>().toEqualTypeOf<PageHost | undefined>();
  });

  it("loads a page side for the values that need one, at the moment it says", () => {
    const table = SWITCHES.map(({ rules }: Switch<unknown>) => [
      rules.id,
      rules.at,
      rules.hook,
      rules.loads(rules.default),
    ]);
    expect(table).toEqual([
      ["network", "engine", "launcher", false],
      ["renderers", "engine", "renderer", false],
      ["autorun", "use", "autorun", true],
      ["markup", "use", "markup", false],
      ["threads", "use", "isolated", true],
      ["canvas", "use", "canvas", false],
    ]);
    expect(network.loads(["https://api.example.org"])).toBe(true);
    expect(renderers.loads("package") && renderers.loads(["toy"])).toBe(true);
    expect(autorun.loads("off")).toBe(false);
    expect(markup.loads("text")).toBe(true);
    expect(threads.loads("off")).toBe(false);
  });

  it("is made stricter by value: every package is not a package of that name", () => {
    expect(renderers.stricter(["package"], "package")).toBe(true);
    expect(renderers.stricter("package", ["package"])).toBe(false);
    expect(threads.stricter("off", "auto")).toBe(true);
    expect(threads.stricter("auto", "off")).toBe(false);
    expect([canvas.stricter("off", "on"), canvas.stricter("on", "off")]).toEqual([true, false]);
  });
});
