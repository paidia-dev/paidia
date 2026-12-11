// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the network switch makes at build time (docs/plan.md D105, D119): a worker frame
 * document per policy for the site's list, and the record `index.json` keeps of it. Node only.
 */
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { SwitchBuild } from "../switch.ts";
import { withNetwork } from "./policy.ts";

/**
 * The worker frames made for a network list (D105): each default document with its policy
 * replaced, written to `frame/network/<policy>/<hash>.html`. The entries' keys are the
 * directory under `frame/`, so the header rules and `verify` treat them like any other.
 */
export async function networkFrames(
  out: string,
  frames: Record<"wasm" | "eval" | "plain", { path: string }>,
  network: readonly string[],
  prefix = "frame/",
): Promise<Record<"wasm" | "eval" | "plain", { path: string; header: string }>> {
  const made = {} as Record<"wasm" | "eval" | "plain", { path: string; header: string }>;
  // A frame directory copied from the Nix store keeps its read-only mode.
  const { mode } = await stat(join(out, prefix));
  if (!(mode & 0o200)) await chmod(join(out, prefix), mode | 0o200);
  for (const kind of ["wasm", "eval", "plain"] as const) {
    const html = withNetwork(await readFile(join(out, frames[kind].path), "utf8"), network);
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1];
    const hash = createHash("sha256").update(html).digest("hex").slice(0, 12);
    const path = `${prefix}network/${kind}/${hash}.html`;
    await mkdir(join(out, prefix, "network", kind), { recursive: true });
    await writeFile(join(out, path), html);
    made[kind] = { path, header: `${meta}; sandbox allow-scripts` };
  }
  return made;
}

/** What `index.json`'s `sandbox` records for a list: the list, and the documents made for it. */
export function networkRecord(
  network: readonly string[],
  listed: Record<"wasm" | "eval" | "plain", { path: string }> | undefined,
): Record<string, unknown> {
  return {
    ...(network.length > 0 ? { network } : {}),
    ...(listed
      ? { frames: { wasm: listed.wasm.path, eval: listed.eval.path, plain: listed.plain.path } }
      : {}),
  };
}

export const networkBuild = Object.freeze<SwitchBuild<readonly string[]>>({
  flag: Object.freeze({ takes: "<origin>", multiple: true }),
  parse: (texts) => texts,
  record: (value) => (value.length > 0 ? value : undefined),
  frames: (value, { out, frames, prefix }) => networkFrames(out, frames, value, prefix),
});
