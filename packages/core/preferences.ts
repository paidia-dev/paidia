/**
 * The reader's settings (docs/plan.md D191): Vim's keys and wrapped lines, as they chose them with a
 * control. A choice holds for every playground of the page at once, whatever its markup says, and is
 * kept in `localStorage` for the site's other pages and the next visit. `configure({ rememberSettings:
 * false })` neither writes nor reads it: then it holds for this page alone.
 *
 * What the page itself changes (`setKeymap()`, `update()`, an attribute) is of its playground alone,
 * and kept nowhere. The later of the two holds.
 */
import { settings } from "../kernel/index.ts";
import { own } from "../protocol/freeze.ts";
import { boolean, is, oneOf } from "../protocol/schema.ts";
import type { Keymap } from "./editor.ts";

/** What a reader may choose. */
export interface Preferences {
  keymap?: Keymap;
  wrap?: boolean;
}

/** The one entry of `localStorage`: `{ "keymap": "vim", "wrap": true }`, or one of them. */
export const PREFERENCES_KEY = "paidia:settings";

const VALUES = { keymap: oneOf(["default", "vim"]), wrap: boolean() };

/** What the reader chose on this page. */
let chosen: Preferences = {};
const listeners = new Set<(change: Preferences) => void>();

/** `?pg-storage=off` in the page's address: nothing is kept in the browser at that visit (for probes). */
export const storageOff = (): boolean =>
  /[?&]pg-storage=off(&|$)/.test(globalThis.location?.search ?? "");

/** Where the settings are kept; none for a site that turned it off, or in a browser that refuses it. */
export function settingsStore(): Storage | undefined {
  if (!settings().rememberSettings || storageOff()) return undefined;
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** What was kept: a value that is none of the setting's, and any other key, is left out. */
function stored(): Preferences {
  try {
    const kept = own(JSON.parse(settingsStore()?.getItem(PREFERENCES_KEY) ?? "{}"));
    return Object.fromEntries(
      Object.entries(VALUES).flatMap(([name, value]) =>
        is(value as never, kept[name]) ? [[name, kept[name]]] : [],
      ),
    );
  } catch {
    return {};
  }
}

/** What the reader chose, here or before: a playground starts with it. */
export const preferences = (): Preferences => ({ ...stored(), ...chosen });

/** The reader chose: every playground of the page follows, and the choice is kept. */
export function prefer(change: Preferences): void {
  chosen = { ...chosen, ...change };
  try {
    settingsStore()?.setItem(PREFERENCES_KEY, JSON.stringify({ ...stored(), ...change }));
  } catch {
    // A store that is full, or refuses: the choice holds on this page.
  }
  for (const listener of [...listeners]) listener(change);
}

/** Calls `listener` with each later choice, until the function it returns is called. */
export function onPreference(listener: (change: Preferences) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
