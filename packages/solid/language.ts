/**
 * The package a playground or a snapshot names, as the catalog holds it
 * (manifest, highlighter, renderers), for item views that draw its own kinds
 * and highlight its code. Loads the manifest and grammar only, never an engine.
 */
import { createEffect, createMemo, createSignal, untrack } from "solid-js";
import type { Playground } from "../core/playground.ts";
import type { CatalogEntry, CatalogView } from "../kernel/index.ts";

const catalogIds = new WeakMap<CatalogView, number>();
let lastId = 0;

/** A number for each catalogue, so an effect's compute returns a primitive and applies only when it changes. */
function idOf(catalog: CatalogView): number {
  let id = catalogIds.get(catalog);
  if (id === undefined) {
    id = ++lastId;
    catalogIds.set(catalog, id);
  }
  return id;
}

/** The catalog entry of `name()` in `catalog()`, once loaded; undefined before, and when it does not load. */
export function useCatalog(
  catalog: () => CatalogView,
  name: () => string | undefined,
): () => CatalogEntry | undefined {
  const [language, setLanguage] = createSignal<CatalogEntry>();
  const current = createMemo(catalog);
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
    () => pg().catalog,
    () => pg().language?.id,
  );
}
