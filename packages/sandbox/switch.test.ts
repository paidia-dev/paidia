import { describe, expect, expectTypeOf, it } from "vitest";
import type * as autorun from "./autorun/page.ts";
import type * as markup from "./markup/page.ts";
import type * as network from "./network/page.ts";
import type * as renderers from "./renderers/page.ts";
import type {
  Autorun,
  Hook,
  HookHosts,
  PageHooks,
  PageHost,
  Switch,
  SwitchBuild,
  SwitchPage,
  SwitchVerify,
} from "./switch.ts";

describe("the shape of a switch (D134)", () => {
  it("is closed towards the kernel: what it lends, and where it asks", () => {
    // A member added here is a new extension point of the kernel (.claude/rules/sandbox.md).
    expectTypeOf<keyof PageHost>().toEqualTypeOf<
      "frameSource" | "openFrame" | "openInlineFrame" | "autorunBy"
    >();
    expectTypeOf<keyof PageHooks>().toEqualTypeOf<"markup" | "autorun" | "launcher" | "renderer">();
    expectTypeOf<keyof HookHosts>().toEqualTypeOf<Hook>();
  });

  it("fits the page sides there are, and one that does not exist", async () => {
    expectTypeOf<typeof network>().toExtend<SwitchPage<readonly string[], "launcher">>();
    expectTypeOf<typeof renderers>().toExtend<
      SwitchPage<"built-in" | "package" | readonly string[], "renderer">
    >();
    expectTypeOf<typeof markup>().toExtend<SwitchPage<"html" | "text", "markup">>();
    // The autorun page side gives the hook itself: the list of the switches wraps it.
    expectTypeOf<ReturnType<typeof autorun.page>>().resolves.toEqualTypeOf<Autorun>();

    const fifth: Switch<"shut" | "open", "launcher"> = {
      rules: {
        id: "fifth",
        default: "shut",
        validate(value, what = "fifth") {
          if (value === "shut" || value === "open") return value;
          throw new TypeError(`${what} ${JSON.stringify(value)} must be "shut" or "open"`);
        },
        stricter: (next, current) => next === current || next === "shut",
        describe: (value) => value,
        remedy: "give `paidia site --fifth open` and configure the same value",
        loads: (value) => value === "open",
        at: "engine",
        hook: "launcher",
      },
      load: async () => ({ page: (_value, host) => ({ launcher: () => host.openFrame as never }) }),
    };
    const build: SwitchBuild<"shut" | "open"> = {
      flag: { takes: "open" },
      parse: ([text]) => text,
      record: (value) => (value === "open" ? value : undefined),
    };
    const verify: SwitchVerify = { findings: () => [] };
    expect(build.record(fifth.rules.validate(build.parse(["open"])))).toBe("open");
    expect(verify.findings({})).toEqual([]);
    // What the kernel lends none, or not always, is not there to use.
    expectTypeOf<HookHosts["markup"]>().toBeUndefined();
    expectTypeOf<HookHosts["renderer"]>().toEqualTypeOf<PageHost | undefined>();
  });
});
