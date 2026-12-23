/**
 * The language of a place in the page (docs/plan.md D81), read and watched: what the labels
 * (`i18n.ts`) and a package's titles (`model/speech.ts`) are in.
 */

/** What the language resolution needs of a node: both elements and shadow roots have these. */
interface NodeLike {
  parentNode?: NodeLike | null;
  host?: NodeLike;
  getAttribute?: (name: string) => string | null;
}

/** The node, its parents, and across a shadow root its host's, up to the document element. */
function lineage(node: NodeLike | null | undefined): NodeLike[] {
  const list: NodeLike[] = [];
  for (let n = node ?? null; n; n = n.parentNode ?? n.host ?? null)
    if (typeof n.getAttribute === "function") list.push(n);
  const root = typeof document === "undefined" ? undefined : document.documentElement;
  if (root && !list.includes(root as NodeLike)) list.push(root as NodeLike);
  return list;
}

/**
 * The language of a node: its own `lang`, else the nearest ancestor's across
 * shadow roots, else `<html lang>`, else `en`.
 */
export function resolveLanguage(node?: Node | null): string {
  for (const n of lineage(node as NodeLike | null | undefined)) {
    const lang = n.getAttribute?.("lang")?.trim();
    if (lang) return lang;
  }
  return "en";
}

/**
 * Calls `onChange` with the new language when the node's `lang`, an
 * ancestor's or `<html lang>` changes; returns the way to stop. A page that
 * switches its language re-renders its playgrounds.
 */
export function watchLanguage(node: Node, onChange: (language: string) => void): () => void {
  if (typeof MutationObserver === "undefined") return () => {};
  let last = resolveLanguage(node);
  const observer = new MutationObserver(() => {
    const next = resolveLanguage(node);
    if (next === last) return;
    last = next;
    onChange(next);
  });
  for (const n of lineage(node as NodeLike))
    observer.observe(n as Node, { attributes: true, attributeFilter: ["lang"] });
  return () => observer.disconnect();
}
