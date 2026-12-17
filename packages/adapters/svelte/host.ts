// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the generated Svelte components share (docs/plan.md D127), so each is small: loading the
 * elements' definition, listening to an element's events, and writing properties that are not
 * text.
 */

let defined: Promise<unknown> | undefined;

/**
 * Loads the elements' definition, in the browser only; a component calls it when it mounts, so a
 * page need not import `@paidia/core/element/define`. Resolves when they are defined.
 */
export function defineElements(): Promise<void> {
  if (typeof customElements === "undefined") return Promise.resolve();
  defined ??= import("@paidia/core/element/define");
  return defined.then(() => undefined);
}

/** Equal by identity, or two plain objects or arrays of equal JSON: an inline `messages={{ … }}` is not a change. */
const plain = (v: unknown): boolean =>
  typeof v === "object" &&
  v !== null &&
  [Object.prototype, Array.prototype].includes(Object.getPrototypeOf(v));
export function same(a: unknown, b: unknown): boolean {
  try {
    return Object.is(a, b) || (plain(a) && plain(b) && JSON.stringify(a) === JSON.stringify(b));
  } catch {
    return false;
  }
}

/** Listens to each event; the returned function stops them all. */
export function listen(
  el: Element,
  handlers: Record<string, (event: CustomEvent) => void>,
): () => void {
  const offs = Object.entries(handlers).map(([type, handler]) => {
    el.addEventListener(type, handler as EventListener);
    return () => el.removeEventListener(type, handler as EventListener);
  });
  return () => {
    for (const off of offs) off();
  };
}

/** Writes each property that is not undefined and differs from what it was last given. */
export function assign(
  el: Element,
  given: Record<string, unknown>,
  values: Record<string, unknown>,
): void {
  for (const [name, next] of Object.entries(values)) {
    if (next === undefined || same(given[name], next)) continue;
    given[name] = next;
    (el as unknown as Record<string, unknown>)[name] = next;
  }
}
