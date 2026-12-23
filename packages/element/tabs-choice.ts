/**
 * The tabs the reader chose in groups of playgrounds (`<paidia-tabs sync>`, docs/plan.md D196), by the
 * groups' name: kept in the page's `localStorage` under `paidia:tabs:<name>` as a list of the tabs'
 * names, the latest first, so that one name serves groups of languages and groups of versions. It is
 * kept where the reader's settings are, or nowhere (`core/preferences.ts`).
 */
import { settingsStore } from "../core/preferences.ts";

/** How many choices are kept. */
const KEPT = 16;

/** The choices of this page, which hold also where the browser stores nothing. */
const here = new Map<string, readonly string[]>();

const keyOf = (sync: string) => `paidia:tabs:${sync}`;

/** The names of the tabs chosen in groups of the name `sync`, the latest first. */
export function choices(sync: string): readonly string[] {
  const known = here.get(sync);
  if (known) return known;
  try {
    const kept: unknown = JSON.parse(settingsStore()?.getItem(keyOf(sync)) ?? "[]");
    if (Array.isArray(kept)) return kept.filter((name) => typeof name === "string");
  } catch {
    // Not what this wrote: nothing was chosen.
  }
  return [];
}

/** The reader chose the tab `name` in a group of the name `sync`. */
export function choose(sync: string, name: string): void {
  const now = [name, ...choices(sync).filter((other) => other !== name)].slice(0, KEPT);
  here.set(sync, now);
  try {
    settingsStore()?.setItem(keyOf(sync), JSON.stringify(now));
  } catch {
    // The store is full: the choice holds on this page.
  }
}
