// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A control's key as its button says it (docs/plan.md D137, D140): `aria-keyshortcuts` names the
 * chord on the reader's platform, in the notation of WAI-ARIA (`Control+Enter`, `Meta+Enter` on a
 * Mac), from the key a control's row gives in CodeMirror's (`Mod-Enter`).
 */
import { keyOf, strokeOf } from "../core/controls/control.ts";

/** ARIA's names where they differ from the stroke's (`strokeOf`). */
const NAMES: Record<string, string> = { Ctrl: "Control", " ": "Space", "+": "Plus" };

/**
 * `key` (CodeMirror's notation) as `aria-keyshortcuts` says it on a Mac or elsewhere; undefined if
 * it is no stroke, or one that does nothing there: on a Mac, Option with a character (and Shift
 * or not) types a character, so the editor never presses a control on it (`strokesOf`).
 */
export function ariaShortcut(key: string, mac: boolean): string | undefined {
  const stroke = strokeOf(key, mac);
  if (stroke === undefined) return undefined;
  const parts = stroke.split(/-(?!$)/);
  const typed = [...(parts.at(-1) ?? "")].length === 1;
  if (
    mac &&
    typed &&
    parts.slice(0, -1).every((p) => p === "Alt" || p === "Shift") &&
    parts.includes("Alt")
  )
    return undefined;
  return parts.map((part) => NAMES[part] ?? part).join("+");
}

/**
 * The editor's own keys for what a control does too (D171), on a Mac and elsewhere. They are not
 * the control's: the editor takes them, and a site's control may have one.
 */
const EDITOR_KEYS: Readonly<Record<string, readonly [mac: string, other: string] | undefined>> = {
  undo: ["Mod-z", "Mod-z"],
  redo: ["Mod-Shift-z", "Mod-y"],
};

/** The shortcut of the control `name` on the reader's platform (a Mac by `navigator.platform`, as the editor tells one). */
export const shortcutOf = (name: string): string | undefined => {
  const mac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "");
  const key = keyOf(name) ?? EDITOR_KEYS[name]?.[mac ? 0 : 1];
  return key === undefined ? undefined : ariaShortcut(key, mac);
};
