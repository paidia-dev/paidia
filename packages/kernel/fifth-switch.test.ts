import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSandboxRecord } from "../build/sandbox-record.ts";
import { directoryIndex, validateIndex } from "../protocol/directory.ts";
import { json } from "../protocol/schema-json.ts";
import { SWITCHES } from "../sandbox/index.ts";
import {
  buildSwitches,
  findingsOf,
  flagsOf,
  notesOn,
  readFlags,
  recordOf,
  summaryOf,
  TOOLS,
  type Tool,
  usageOf,
} from "../sandbox/node.ts";
import { checkSwitches, RULES, type SwitchOptions, stricterBy } from "../sandbox/rules.ts";
import type { PageHooks, PageHost, Switch, SwitchRules } from "../sandbox/switch.ts";
import { mismatchOf } from "./frames.ts";
import { networkHooks } from "./switches.ts";

/** A switch that does not exist, for the loops that take a list: nothing registers one. */
type Door = "shut" | "open";
const door: SwitchRules<Door> = {
  id: "door",
  default: "shut",
  validate(value, what = "door") {
    if (value === "shut" || value === "open") return value;
    throw new TypeError(`${what} ${JSON.stringify(value)} must be "shut" or "open"`);
  },
  stricter: (next, current) => next === current || next === "shut",
  describe: (value) => value,
  remedy: "give `paidia site --door open` and configure the same value",
  loads: (value) => value === "open",
  at: "engine",
  hook: "launcher",
};
const tool: Tool<Door> = {
  rules: door,
  build: {
    flag: { takes: "open" },
    parse: ([text]) => text,
    record: (value) => (value === "open" ? value : undefined),
    note: (manifest, value) => (value === "open" ? `${manifest.id} has a door` : undefined),
  },
  verify: {
    findings: ({ door }) =>
      door === "ajar" ? [{ check: "sandbox door", ok: false, message: "it is ajar" }] : [],
  },
};
const rules = [...RULES, door];
const tools = [...TOOLS, tool];
const check = (given: object) => checkSwitches(given, undefined, "", rules);

describe("a switch more in the list (D134)", () => {
  it("is checked as configure checks it, keeps its value, and may only be made stricter", () => {
    const open = check({ door: "open" });
    expect(() => check({ door: "ajar" })).toThrow(/^door "ajar" must be/);
    expect(checkSwitches({ autorun: "off" }, open, "", rules)).toMatchObject({
      door: "open",
      autorun: "off",
    });
    expect(stricterBy(check({}), open, rules)).toBe(true);
    expect(stricterBy(open, check({}), rules)).toBe(false);
  });

  it("is read from the command line, recorded, and compared with the page", async () => {
    expect(usageOf(tools)).toBe(`${usageOf()} [--door open]`);
    expect(flagsOf(tools)["door"]).toEqual({ type: "string", multiple: false });
    const built = check(readFlags({ door: "open", autorun: "off" }, tools));
    expect(recordOf(built, tools)).toEqual({ autorun: "off", door: "open" });
    const { record } = await buildSwitches(
      built,
      { out: "/nowhere", frames: {} as never, prefix: "frame/" },
      tools,
    );
    expect(record).toEqual({ autorun: "off", door: "open" });
    expect(mismatchOf(record, built, rules)).toBeUndefined();
    expect(mismatchOf(record, check({ autorun: "off" }), rules)).toBe(
      'the directory was built with door "open" and the page\'s configure({ sandbox }) says "shut": give `paidia site --door open` and configure the same value',
    );
    expect(mismatchOf(undefined, built, rules)).toMatch(/^the directory was built with autorun/);
  });

  it("is verified, shown, and noted for a package", () => {
    expect(findingsOf({ door: "ajar" }, tools)).toHaveLength(1);
    expect(summaryOf({ door: "open" }, rules)).toBe(`${summaryOf({})}, door open`);
    expect(notesOn({ id: "toy" }, check({ door: "open" }), tools)).toEqual(["toy has a door"]);
  });

  it("is compared with the directory a site's integration is given", async () => {
    const dir = await mkdtemp(join(tmpdir(), "door-"));
    await writeFile(join(dir, "index.json"), JSON.stringify({ sandbox: { door: "open" } }));
    const expecting = (sandbox: object) => () => checkSandboxRecord(dir, sandbox, rules);
    expect(expecting({ door: "open" })).not.toThrow();
    expect(expecting({})).toThrow(/built for .*, door open and .* says .*, door shut: .* --door\)/);
  });

  it("is loaded before an engine, which starts only with its hook", async () => {
    const host = {} as PageHost;
    const asked: unknown[] = [];
    const launcher: PageHooks["launcher"] = (inner) => inner;
    /** A start with the door in place of the switch whose hook it gives. */
    const start = (value: Door, hooks: unknown, hook: "launcher" | "renderer" = "launcher") => {
      const row: Switch<Door> = {
        rules: { ...door, hook },
        load: async () => ({
          page: (value, lent) => {
            asked.push([value, lent]);
            return hooks as PageHooks;
          },
        }),
      };
      const others = (SWITCHES as readonly Switch<unknown>[]).filter((s) => s.rules.hook !== hook);
      const switches = [...others, row];
      const listed = switches.map((s) => s.rules);
      const values = checkSwitches({ door: value }, undefined, "", listed);
      return networkHooks(host, switches, values);
    };
    expect((await start("shut", { launcher })).launcher).toBeUndefined();
    expect(asked).toEqual([]);
    expect((await start("open", { launcher })).launcher).toBe(launcher);
    expect(asked).toEqual([["open", host]]);
    // A hook the start does not use itself is waited for too, and an answer without one the kernel
    // can ask is no start: a function, or an object of functions.
    const usable = { permits: () => true };
    expect((await start("open", { renderer: usable }, "renderer")).launcher).toBeUndefined();
    const none = [undefined, null, false, "x", {}, { ...usable, enlist: null }];
    for (const answer of [null, undefined, {}, ...none.map((renderer) => ({ renderer }))])
      await expect(start("open", answer, "renderer")).rejects.toMatchObject({
        code: "package-invalid",
        message: expect.stringMatching(/its page side gives no usable "renderer"/),
      });
  });
});

describe("the switches there are", () => {
  it("have one set of keys: the options', the list's and the index's", () => {
    // Typed by the options: a switch added to them must be added here, and to the index's schema.
    const lowered: Required<SwitchOptions> = {
      network: ["https://api.example.org"],
      renderers: "package",
      autorun: "off",
      markup: "text",
      threads: "off",
      canvas: "on",
    };
    expect(Object.keys(lowered)).toEqual(RULES.map((s) => s.id));
    type Schema = { properties: Record<string, Schema> };
    const { properties } = (json(directoryIndex) as Schema).properties["sandbox"] as Schema;
    expect(Object.keys(properties)).toEqual([...RULES.map((s) => s.id), "frames"]);

    const sandbox = recordOf(checkSwitches(lowered));
    expect(sandbox).toEqual(lowered);
    const index = { paidia: 2, blobs: "blobs/", packages: [], frames: FRAMES, sandbox };
    expect(validateIndex(index).sandbox).toEqual(lowered);
  });
});

const FRAMES = Object.fromEntries(
  ["wasm", "eval", "plain", "render"].map((kind) => [kind, `frame/${kind}/0.html`]),
);
