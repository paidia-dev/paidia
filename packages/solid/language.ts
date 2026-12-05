/**
 * The package a playground or a snapshot names, as the catalog holds it
 * (manifest, highlighter, renderers), for item views that draw its own kinds
 * and highlight its code. Loads the manifest and grammar only, never an engine.
 */
import { createEffect, createMemo, createSignal, untrack } from "solid-js";
import type { Playground } from "../core/playground.ts";
import type { CatalogEntry, CatalogView } from "../kernel/catalog.ts";

const registryIds = new WeakMap<CatalogView, number>();
let lastId = 0;

/** A number for each registry, so an effect's compute returns a primitive and applies only when it changes. */
function idOf(registry: CatalogView): number {
  let id = registryIds.get(registry);
  if (id === undefined) {
    id = ++lastId;
    registryIds.set(registry, id);
  }
  return id;
}

/** The catalog entry of `name()` in `registry()`, once loaded; undefined before, and when it does not load. */
export function useCatalog(
  registry: () => CatalogView,
  name: () => string | undefined,
): () => CatalogEntry | undefined {
  const [language, setLanguage] = createSignal<CatalogEntry>();
  const current = createMemo(registry);
  createEffect(
    () => `${idOf(current())}\0${name() ?? ""}`,
    (key) => {
      const wanted = key.slice(key.indexOf("\0") + 1);
      const catalog = untrack(current);
      let live = true;
      if (!wanted) {
        setLanguage(undefined);
        return undefined;
      }
      catalog.language(wanted).then(
        (l) => live && setLanguage(() => l),
        () => live && setLanguage(undefined),
      );
      return () => {
        live = false;
      };
    },
  );
  return language;
}

/** The catalog entry of a playground's package. */
export function useLanguage(pg: () => Playground): () => CatalogEntry | undefined {
  return useCatalog(
    () => pg().registry,
    () => pg().language?.id,
  );
}
