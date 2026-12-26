/**
 * The sandbox a built playgrounds directory was given (docs/plan.md D105), compared with
 * the one a site's integration (`@paidia/astro`, `@paidia/core/vite`) is told: the two must be the
 * same values, so the headers, the frames and the page's `configure` cannot differ. The
 * directory records its sandbox in `index.json`; the integration's `sandbox` option says what
 * the site expects, and a difference fails the build with the flag to change.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { own } from "../protocol/freeze.ts";
import { summaryOf } from "../sandbox/node.ts";
import {
  type AnyRules,
  checkSwitches,
  onlySwitches,
  RULES,
  type SwitchOptions,
  switchValue,
} from "../sandbox/rules.ts";

/**
 * What a site says its sandbox is, a key per switch, as its page's `configure({ sandbox })`: the
 * values given to `mkPlaygrounds { sandbox }` or to the flags of `paidia site`.
 */
export type SandboxBuild = SwitchOptions;

/** The sandbox an `index.json` records, each value as it is there: a default that is a list too, a word only when it is not the default. */
export function recordedSandbox(dir: string, rules: AnyRules = RULES): Record<string, unknown> {
  let recorded: Readonly<Record<string, unknown>> = {};
  try {
    recorded = own(JSON.parse(readFileSync(join(dir, "index.json"), "utf8")).sandbox ?? {});
  } catch {
    // No index: what reads it next says so.
  }
  const read: Record<string, unknown> = own({});
  for (const s of rules) {
    const value = recorded[s.id] ?? s.default;
    if (Array.isArray(value) || value !== s.default) read[s.id] = value;
  }
  return read;
}

/**
 * Throws unless `dir` is a directory, built for the `sandbox` the site expects (none
 * means the default). The values are checked as `configure` checks them: a key that names no
 * switch throws too. `consent` is none, since no build records it.
 */
export function checkSandboxRecord(dir: string, expected: SandboxBuild | undefined): void {
  checkRecord(dir, expected, RULES);
}

/** `checkSandboxRecord` over other rules: a test's, with a switch more. */
export function checkRecord(
  dir: string,
  expected: SandboxBuild | undefined,
  rules: AnyRules,
): void {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory())
    throw new Error(
      `${dir} is not a directory: build the playgrounds directory first (paidia site ${dir} <package>…, or packages.playgrounds of a flake)`,
    );
  const own = onlySwitches(expected ?? {}, "sandbox: ", undefined, rules);
  const want = checkSwitches(own, undefined, "sandbox.", rules);
  const have = recordedSandbox(dir, rules);
  // Switch by switch, the record as it is: an origin twice, or a word in a list, is no build's.
  const same = (s: AnyRules[number]) =>
    s.describe(have[s.id] ?? s.default) === s.describe(switchValue(want, s));
  if (!rules.every(same))
    throw new Error(
      `the playgrounds directory ${dir} was built for ${summaryOf(have, rules)} and the site's sandbox option says ${summaryOf(want, rules)}: build the directory with the same values (mkPlaygrounds { sandbox }, or paidia site ${rules.map((s) => `--${s.id}`).join(" ")})`,
    );
}
