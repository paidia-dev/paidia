// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a site has made ready of a language ahead of the reader (docs/plan.md D175): the value of
 * `<paidia-playground preload>`, `configure({ defaults: { preload } })` and the option `preload`.
 */

/** Nothing; the language's files, downloaded; or its engine too, started and waiting. */
export type Preload = "none" | "files" | "engine";

/** What there is to make ready: the files alone, or the engine too. */
export type PreloadStage = Exclude<Preload, "none">;

export const PRELOADS: readonly Preload[] = Object.freeze(["none", "files", "engine"]);

/** What to make ready, by a playground's own value and the site's default for all: undefined for nothing. */
export function preloads(
  own: Preload | undefined,
  site: Preload | undefined,
): PreloadStage | undefined {
  const stage = own ?? site;
  return stage === "files" || stage === "engine" ? stage : undefined;
}
