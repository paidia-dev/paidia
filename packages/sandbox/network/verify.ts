// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What `paidia verify` checks of the network switch's record (docs/plan.md D105, D119): the
 * list in `index.json` is sound and has frames made for it exactly when it is not empty, each
 * of those frames' meta policy carries the list in `connect-src` and nothing else reaches the
 * network, and so does the header a host serves them with. Node only.
 */
import type { Finding } from "../../protocol/finding.ts";
import type { SwitchVerify } from "../switch.ts";
import { validateNetwork } from "./validate.ts";

/** The recorded list is well formed, with a frame per worker policy exactly when there is one. */
export function recordFindings(recorded: {
  readonly network?: readonly string[] | undefined;
  readonly frames?: unknown;
}): Finding[] {
  const findings: Finding[] = [];
  const network = recorded.network ?? [];
  try {
    const sound = validateNetwork(network, "index.json sandbox.network");
    if (sound.join(" ") !== network.join(" "))
      findings.push({
        check: "sandbox network",
        ok: false,
        message: "the list is not sorted, or repeats an origin",
      });
  } catch (error) {
    findings.push({
      check: "sandbox network",
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    });
  }
  if (network.length > 0 !== (recorded.frames !== undefined))
    findings.push({
      check: "sandbox frames",
      ok: false,
      message:
        network.length > 0
          ? "a network list is recorded with no frames made for it"
          : "frames for a network list are recorded with no list",
    });
  return findings;
}

export const networkVerify: SwitchVerify = Object.freeze({ findings: recordFindings });

/** What is wrong with a network frame's `connect-src` (meta or header), if anything. */
export function connectProblem(
  sources: readonly string[] | string | undefined,
  network: readonly string[],
  where: "meta policy" | "header",
): string | undefined {
  const joined = (Array.isArray(sources) ? sources.join(" ") : (sources ?? "")) as string;
  if (joined === network.join(" ")) return undefined;
  return where === "meta policy"
    ? `connect-src is [${joined}], the recorded list is [${network.join(" ")}]`
    : `its header's connect-src is [${joined}], the recorded list is [${network.join(" ")}]`;
}
