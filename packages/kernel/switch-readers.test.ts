import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { network } from "../sandbox/network/validate.ts";
import { checkSwitches, RULES, switchValue } from "../sandbox/rules.ts";
import { settings } from "./config.ts";

const packages = join(import.meta.dirname, "..");
const sources = readdirSync(packages, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .filter((file) => !file.includes("node_modules"))
  .map((file) => ({
    file: relative(packages, join(packages, file)),
    text: readFileSync(join(packages, file), "utf8"),
  }));
const holding = (pattern: RegExp) =>
  sources
    .filter(({ text }) => pattern.test(text))
    .map(({ file }) => file)
    .sort();

/**
 * Each list below is closed. A file that joins one reads a switch by its name, or a value past the
 * loops: the next switch would be missed there (docs/plan.md D134 names those that may).
 */
describe("who reads a switch's value (D134)", () => {
  it("is nobody outside the kernel: the settings hold the consent alone, and a checked value has no key to read", () => {
    const built = checkSwitches({ autorun: "off" });
    // @ts-expect-error The values are opaque: a step that reads one switch would miss the others.
    void built.autorun;
    // @ts-expect-error The page's settings have no switch.
    void settings().sandbox.autorun;
    expect(Object.keys(settings().sandbox)).toEqual(["consent"]);
    expect(switchValue(built, network)).toEqual([]);
  });

  it("is one of six files of the kernel, where the keys have their names", () => {
    // `admit.ts` refuses a mark itself, whatever the autorun rules say; `registry.ts` reads `consent`.
    expect(holding(/\bsandboxSettings\b/)).toEqual(
      ["admit", "config", "frames", "html", "registry", "switches"].map(
        (name) => `kernel/${name}.ts`,
      ),
    );
  });

  it("is a loop: what takes a value out of the checked ones, and what can name a switch to it", () => {
    expect(holding(/\bswitchValue\b/)).toEqual([
      "build/sandbox-record.ts",
      "kernel/frames.ts",
      "kernel/switches.ts",
      "sandbox/node.ts",
      "sandbox/rules.ts",
    ]);
    // Outside its own directory: the three lists, and `paidia headers --network`.
    const ids = RULES.map((s) => s.id).join("|");
    expect(holding(new RegExp(`["'][^"']*/(${ids})/validate\\.ts["']`))).toEqual([
      "build/cli.ts",
      "sandbox/index.ts",
      "sandbox/node.ts",
      "sandbox/rules.ts",
    ]);
  });
});
