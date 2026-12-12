/**
 * The site's CodeMirror extensions (docs/plan.md D124, D138): `configure({ editorExtensions })`
 * and a playground's own, given as arrays or as a lazy import. They are opaque here: the model
 * extends them into each editor after its own configuration (`extend()`), so the editor's keys
 * and marks keep their precedence, and CodeMirror itself says when a value is not an extension
 * (a second copy of its packages is the usual cause).
 */
import type { EditorExtensionsSource } from "../kernel/index.ts";

const flatten = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null) {
    const module = value as { default?: unknown; extensions?: unknown };
    if (module.default !== undefined) return flatten(module.default);
    if (module.extensions !== undefined) return flatten(module.extensions);
  }
  return value === undefined ? [] : [value];
};

/**
 * The extensions to add: the site's, then the playground's. A source that fails to load is
 * said in the console and left out: the editor still works.
 */
export async function resolveEditorExtensions(
  own: EditorExtensionsSource | undefined,
  site: readonly unknown[],
): Promise<readonly unknown[]> {
  const found: unknown[] = [];
  for (const source of [...site, own]) {
    if (source === undefined) continue;
    if (!Array.isArray(source) && typeof source !== "function") {
      console.error(
        "editorExtensions: expected an array of CodeMirror extensions, or a function that imports a module of them",
      );
      continue;
    }
    try {
      found.push(
        ...flatten(typeof source === "function" ? await (source as () => unknown)() : source),
      );
    } catch (error) {
      console.error("editorExtensions did not load; the editor starts without them:", error);
    }
  }
  return found;
}
