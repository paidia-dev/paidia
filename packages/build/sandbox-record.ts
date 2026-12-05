/**
 * The sandbox a built playgrounds directory was given (docs/plan.md D105), compared with
 * the one a site's integration (`paidia/astro`, `paidia/vite`) is told: the two must be the
 * same values, so the headers, the frames and the page's `configure` cannot differ. The
 * directory records its sandbox in `index.json`; the integration's `sandbox` option says what
 * the site expects, and a difference fails the build with the flag to change.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateNetwork } from "../frame/policy.ts";

/** What a site says its sandbox is: `mkPlaygrounds { sandbox }`, `paidia site --network --renderers`. */
export interface SandboxBuild {
  /** Origins programs may reach, exact (`https://api.example.org`). */
  network?: readonly string[];
  /** `"built-in"`: a package's own renderers do not run. */
  renderers?: "built-in";
}

/** The sandbox an `index.json` records: `network` sorted, `renderers` only when set. */
export function recordedSandbox(
  dir: string,
): Required<Pick<SandboxBuild, "network">> & Pick<SandboxBuild, "renderers"> {
  let index: { sandbox?: { network?: string[]; renderers?: "built-in" } };
  try {
    index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
  } catch {
    return { network: [] };
  }
  const recorded = index.sandbox;
  return {
    network: [...(recorded?.network ?? [])].sort(),
    ...(recorded?.renderers ? { renderers: recorded.renderers } : {}),
  };
}

/**
 * Throws unless the directory at `dir` was built for the `sandbox` the site expects (none
 * means the default). The origins are checked as `configure` checks them.
 */
export function checkSandboxRecord(dir: string, expected: SandboxBuild | undefined): void {
  const want = {
    network: validateNetwork(expected?.network ?? [], "sandbox.network"),
    renderers: expected?.renderers,
  };
  const have = recordedSandbox(dir);
  const show = (s: { network: readonly string[]; renderers?: string | undefined }) =>
    `network [${s.network.join(" ")}], renderers ${s.renderers ?? "default"}`;
  if (want.network.join(" ") !== have.network.join(" ") || want.renderers !== have.renderers)
    throw new Error(
      `the playgrounds directory ${dir} was built for ${show(have)} and the site's sandbox option says ${show(want)}: build the directory with the same values (mkPlaygrounds { sandbox }, or paidia site --network --renderers)`,
    );
}
