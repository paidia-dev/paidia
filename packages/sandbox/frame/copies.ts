// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Copies of the default's worker frame documents, for a switch that has frames of its own
 * (docs/plan.md D119): each under the switch's directory, `frame/<directory>/<policy>/`, named by its
 * content and headers (`FRAME_HEADERS`). The default's documents stay as they are. Node only.
 */
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { POLICIES, type Policy } from "../../protocol/manifest.ts";
import { FRAME_HEADERS } from "./policy.ts";
import type { BuiltFrame, FrameTarget } from "../switch.ts";

/**
 * Writes each default worker document, changed by `text`, to `<prefix><directory>/<policy>/<hash>.html`,
 * with the header policy that its `<meta>` policy makes. The path's directory is the key of its
 * header rule, so the rules and `verify` treat the copies like any other frame.
 */
export async function writeFrames(
  directory: string,
  { out, frames, prefix }: FrameTarget,
  text: (html: string) => string = (html) => html,
): Promise<Record<Policy, BuiltFrame>> {
  const made = {} as Record<Policy, BuiltFrame>;
  // A frame directory copied from the Nix store keeps its read-only mode.
  const { mode } = await stat(join(out, prefix));
  if (!(mode & 0o200)) await chmod(join(out, prefix), mode | 0o200);
  for (const kind of POLICIES) {
    const html = text(await readFile(join(out, frames[kind].path), "utf8"));
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1];
    if (meta === undefined) throw new Error(`${frames[kind].path} has no policy in a <meta>`);
    const hash = createHash("sha256")
      .update(html + FRAME_HEADERS)
      .digest("hex")
      .slice(0, 12);
    const path = `${prefix}${directory}/${kind}/${hash}.html`;
    await mkdir(join(out, prefix, directory, kind), { recursive: true });
    await writeFile(join(out, path), html);
    made[kind] = { path, header: `${meta}; sandbox allow-scripts` };
  }
  return made;
}
