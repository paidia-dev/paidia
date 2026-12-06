/**
 * The sandbox a built playgrounds directory was given (docs/plan.md D105), compared with
 * the one a site's integration (`paidia/astro`, `paidia/vite`) is told: the two must be the
 * same values, so the headers, the frames and the page's `configure` cannot differ. The
 * directory records its sandbox in `index.json`; the integration's `sandbox` option says what
 * the site expects, and a difference fails the build with the flag to change.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateNetwork } from "../sandbox/network/validate.ts";
import { type Renderers, renderersKey } from "../protocol/directory.ts";

export type { Renderers };

/** What a site says its sandbox is: `mkPlaygrounds { sandbox }`, `paidia site --network --renderers --autorun --markup`. */
export interface SandboxBuild {
  /** Origins programs may reach, exact (`https://api.example.org`). */
  network?: readonly string[];
  /** Whose renderers run; left out, a package's own renderers do not run. */
  renderers?: Renderers;
  /** `"off"` refuses every `autorun` mark (D123); left out, a marked playground runs. */
  autorun?: "off";
  /** `"text"` shows a server's Markdown as text (D122); left out, it is made into nodes. */
  markup?: "text";
}

/** The sandbox an `index.json` records: `network` sorted, `renderers`, `autorun` and `markup` only when set. */
export function recordedSandbox(
  dir: string,
): Required<Pick<SandboxBuild, "network">> &
  Pick<SandboxBuild, "renderers" | "autorun" | "markup"> {
  let index: {
    sandbox?: { network?: string[]; renderers?: Renderers; autorun?: "off"; markup?: "text" };
  };
  try {
    index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
  } catch {
    return { network: [] };
  }
  const recorded = index.sandbox;
  return {
    network: [...(recorded?.network ?? [])].sort(),
    ...(recorded?.renderers ? { renderers: renderersOf(recorded.renderers) } : {}),
    ...(recorded?.autorun === "off" ? { autorun: "off" as const } : {}),
    ...(recorded?.markup === "text" ? { markup: "text" as const } : {}),
  };
}

const renderersOf = (value: Renderers): Renderers =>
  typeof value === "string" ? value : [...new Set(value)].sort();

/**
 * Throws unless the directory at `dir` was built for the `sandbox` the site expects (none
 * means the default). The origins are checked as `configure` checks them.
 */
export function checkSandboxRecord(dir: string, expected: SandboxBuild | undefined): void {
  const want = {
    network: validateNetwork(expected?.network ?? [], "sandbox.network"),
    renderers: expected?.renderers === undefined ? undefined : renderersOf(expected.renderers),
    autorun: expected?.autorun,
    markup: expected?.markup,
  };
  const have = recordedSandbox(dir);
  const show = (s: {
    network: readonly string[];
    renderers?: Renderers | undefined;
    autorun?: "off" | undefined;
    markup?: "text" | undefined;
  }) =>
    `network [${s.network.join(" ")}], renderers ${renderersKey(s.renderers)}, autorun ${s.autorun ?? "marked"}, markup ${s.markup ?? "html"}`;
  if (
    want.network.join(" ") !== have.network.join(" ") ||
    renderersKey(want.renderers) !== renderersKey(have.renderers) ||
    want.autorun !== have.autorun ||
    want.markup !== have.markup
  )
    throw new Error(
      `the playgrounds directory ${dir} was built for ${show(have)} and the site's sandbox option says ${show(want)}: build the directory with the same values (mkPlaygrounds { sandbox }, or paidia site --network --renderers --autorun --markup)`,
    );
}
