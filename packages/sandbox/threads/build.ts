// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the threads switch makes at build time (docs/plan.md D109 row 31, D160): for a directory
 * with a package that needs threads, a copy of each default worker frame document under
 * `frame/threads/<policy>/`, which a host serves with `ISOLATION_HEADERS`. A path of their own, so that
 * foreign code and every other variant, which run in the default's frames, never get one. A
 * directory with no such package, or built with `"off"`, gets no document and no header. Node only.
 */
import { writeFrames } from "../frame/copies.ts";
import type { SwitchBuild } from "../switch.ts";
import type { Threads } from "./validate.ts";

/**
 * What an isolated frame's response carries beside a worker frame's own headers. The first isolates
 * the document and the `blob:` workers it starts, and asks nothing of the page around it. A page that
 * its site isolates whole embeds only documents that send the second; Firefox compares such a frame's
 * opaque origin with the page's, so the third is `cross-origin` (`frame-ancestors` says who may frame it).
 */
export const ISOLATION_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Document-Isolation-Policy": "isolate-and-require-corp",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "cross-origin",
});

export const threadsBuild = Object.freeze<SwitchBuild<Threads>>({
  flag: Object.freeze({ choices: Object.freeze(["off"] as const) }),
  record: (value) => (value === "auto" ? undefined : value),
  packageFrames: async (value, packages, { workersElsewhere, ...target }) => {
    const asks = packages.some((m) =>
      m.workers.some((w) => w.variants.some((v) => v.requires?.includes("threads"))),
    );
    if (value === "off" || !asks || workersElsewhere) return undefined;
    const frames = await writeFrames("threads", target);
    return {
      listed: "isolatedFrames",
      frames: {
        wasm: { ...frames.wasm, headers: ISOLATION_HEADERS },
        eval: { ...frames.eval, headers: ISOLATION_HEADERS },
        plain: { ...frames.plain, headers: ISOLATION_HEADERS },
      },
    };
  },
});
