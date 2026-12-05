/**
 * A build plugin that fails a browser chunk holding the kernel's Node entry (docs/plan.md
 * D111): the engine with an injected launcher and the reader token are for tests under Node,
 * never for a page. The element, embed and test-page builds use it.
 */
import type { Plugin } from "vite";

/** The Node entries, as module ids end. */
const NODE_ENTRIES = ["/packages/kernel/node.ts", "/packages/testing/node.ts"];

interface ChunkLike {
  type: string;
  fileName: string;
  moduleIds?: readonly string[];
  modules?: Record<string, unknown>;
}

/** The Node entries `chunk` holds. */
export function nodeEntriesIn(chunk: ChunkLike): string[] {
  if (chunk.type !== "chunk") return [];
  const ids = chunk.moduleIds ?? Object.keys(chunk.modules ?? {});
  return ids.filter((id) => NODE_ENTRIES.some((entry) => id.endsWith(entry)));
}

export const noNodeEntry: Plugin = {
  name: "paidia-no-node-entry",
  generateBundle(_options, bundle) {
    for (const chunk of Object.values(bundle)) {
      const held = nodeEntriesIn(chunk as ChunkLike);
      if (held.length > 0)
        this.error(
          `${chunk.fileName} holds ${held.join(", ")}: the kernel's Node entry never goes in a browser chunk (docs/plan.md D111)`,
        );
    }
  },
};
