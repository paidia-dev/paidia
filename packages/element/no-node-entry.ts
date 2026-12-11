/**
 * Two build plugins that keep the kernel's Node entry (docs/plan.md D111) off a page: the engine
 * with an injected launcher and the reader token are for tests under Node.
 *
 * - `noNodeEntry` fails a browser chunk that holds it: the builds of the elements, the embed and
 *   the test pages.
 * - `nodeEntryForNode` fails an entry of the npm package's `dist/`, whose files are one module
 *   each, that reaches it and is not one of the tools that run under Node (D135).
 */
import type { Plugin } from "vite";

/** The Node entries, as module ids end. */
const NODE_ENTRIES = ["/packages/kernel/node.ts", "/packages/testing/node.ts"];

/** The entries that run under Node alone, by their sources. */
const NODE_TOOLS = /\/packages\/(?:(?:build|conformance)\/[^/]+|testing\/node)\.ts$/;

interface ChunkLike {
  type: string;
  fileName: string;
  moduleIds?: readonly string[];
  modules?: Record<string, unknown>;
  isEntry?: boolean;
  facadeModuleId?: string | null;
  imports?: readonly string[];
  dynamicImports?: readonly string[];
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

/** The entries of `bundle` that a page may load and that import a Node entry, directly or not. */
export function pagesReachingNode(bundle: Readonly<Record<string, ChunkLike>>): string[] {
  const reaches = (from: ChunkLike): boolean => {
    const seen = new Set<ChunkLike | undefined>([from]);
    for (const chunk of seen) {
      if (chunk === undefined) continue;
      if (nodeEntriesIn(chunk).length > 0) return true;
      for (const name of [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])])
        seen.add(bundle[name]);
    }
    return false;
  };
  return Object.values(bundle)
    .filter((chunk) => chunk.isEntry && !NODE_TOOLS.test(chunk.facadeModuleId ?? ""))
    .filter(reaches)
    .map(({ fileName }) => fileName);
}

export const nodeEntryForNode: Plugin = {
  name: "paidia-node-entry-for-node",
  generateBundle(_options, bundle) {
    const found = pagesReachingNode(bundle as Readonly<Record<string, ChunkLike>>);
    if (found.length > 0)
      this.error(
        `${found.join(", ")}: imports the kernel's Node entry, which only a tool that runs under Node may (docs/plan.md D111, D135)`,
      );
  },
};
