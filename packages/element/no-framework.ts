/**
 * A build plugin that fails a browser chunk holding a framework's runtime or a test tool
 * (docs/plan.md D108's amendment, D127, D129): no framework lives inside the framework, so no
 * file of the elements, the CDN directory or the embed holds Solid, and the accessibility
 * checker of the tests (`axe-core`) never reaches a built file. The wrappers import their
 * framework from the site's own copy; they are not bundled here.
 */
import type { Plugin } from "vite";

/** The packages no built chunk may hold, as the folder name under `node_modules`. */
const FORBIDDEN = /\/node_modules\/(solid-js|@solidjs|axe-core|@axe-core)\//;

interface ChunkLike {
  type: string;
  fileName: string;
  moduleIds?: readonly string[];
  modules?: Record<string, unknown>;
}

/** The modules of a forbidden package that `chunk` holds. */
export function forbiddenModulesIn(chunk: ChunkLike): string[] {
  if (chunk.type !== "chunk") return [];
  const ids = chunk.moduleIds ?? Object.keys(chunk.modules ?? {});
  return ids.filter((id) => FORBIDDEN.test(id));
}

export const noFramework: Plugin = {
  name: "paidia-no-framework",
  generateBundle(_options, bundle) {
    for (const chunk of Object.values(bundle)) {
      const held = forbiddenModulesIn(chunk as ChunkLike);
      if (held.length > 0)
        this.error(
          `${chunk.fileName} holds ${held[0]}: no framework runtime and no test tool goes in a built chunk (docs/plan.md D127)`,
        );
    }
  },
};
