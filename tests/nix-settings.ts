/**
 * `checks.nix-settings` (docs/plan.md D217): what `paidia site` and `paidia verify` take as a setting,
 * `lib.mkPlaygrounds`, `lib.checkSite` and the flake module take by the same name, and nothing else;
 * and the flake module has an option for each switch of the sandbox.
 *
 *   node tests/nix-settings.ts <names.json>    the names that Nix takes (modules/dev/playgrounds.nix)
 */
import { readFileSync } from "node:fs";
import { SETTINGS } from "../packages/build/cli.ts";
import { TOOLS } from "../packages/sandbox/node.ts";

/** The settings that Nix does not take, and why. */
const NOT_IN_NIX: Readonly<Record<string, string>> = {
  frames: "the flake's own, `packages.frame`",
  element: "the flake's own, `packages.element`",
  online: "a derivation has no network",
  remote: "a derivation has no network",
  origin: "it goes with `remote`",
};

/** The names that are no setting of the command, and why. */
const NIX_ALONE: Readonly<Record<string, string>> = {
  packages: "the command's arguments",
  site: "the command's argument",
  engines: "the registry that `languages` names",
  languages: "the packages",
  languagePackages: "read only: what the module made of `languages`",
};

const names = JSON.parse(readFileSync(process.argv[2] as string, "utf8")) as Record<
  "mkPlaygrounds" | "checkSite" | "module" | "sandbox",
  string[]
>;

const problems: string[] = [];
function compare(what: string, given: readonly string[], wanted: readonly string[]): void {
  for (const name of new Set(wanted))
    if (!given.includes(name) && !(name in NOT_IN_NIX))
      problems.push(`${what} does not take ${name}, which the command does`);
  for (const name of given)
    if (!wanted.includes(name) && !(name in NIX_ALONE))
      problems.push(`${what} takes ${name}, which is no setting of the command`);
}

compare("lib.mkPlaygrounds", names.mkPlaygrounds, SETTINGS.site);
compare("lib.checkSite", names.checkSite, SETTINGS.verify);
compare("the flake module", names.module, [...SETTINGS.site, ...SETTINGS.verify]);
compare(
  "the flake module's sandbox",
  names.sandbox,
  TOOLS.map(({ rules }) => rules.id),
);
for (const problem of problems) console.error(problem);
process.exitCode = problems.length === 0 ? 0 : 1;
