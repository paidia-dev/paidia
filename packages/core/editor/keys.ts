/**
 * A control's key in the editor (docs/plan.md D116, D138). The model hands each editor
 * `keyPresser(pg)` as `EditorOptions.onKey`; both rungs, and an editor of the site's own, call it
 * with each `keydown`, before the editor's own keys. It reads the key press as CodeMirror reads
 * one, finds the control of `keyed()` with that key, and presses it with the event. Who wins:
 *
 * - Enter with Ctrl or Meta is the reader's chord for Run (D115): it presses Run, whatever else
 *   is held, and no other control.
 * - A key that types or moves (`typesOrMoves`: no Ctrl, Alt or Meta, and not F1 to F24: a
 *   character, Enter, Tab, Escape, the arrows) is the editor's: no control takes it, and
 *   `defineControl` refuses it. Typing stays typing, and Escape then Tab still leaves the editor.
 * - Any other key is the control's before the editor's own binding (Format's `Shift-Alt-f`,
 *   Rename's `F2`, select-all's `Mod-a`), as Run's `Mod-Enter` always was.
 *
 * A chunk of its own, loaded with the editor; no CodeMirror.
 */
import { keyed, pressControl, strokeOf, typesOrMoves } from "../controls/control.ts";
import type { PlaygroundCore } from "../facade.ts";

// The tables below copy w3c-keyname 2.2.8's (`base`, `shift`; MIT), which CodeMirror reads keys with.

/** The punctuation keys by `keyCode`: unshifted, then shifted (US layout, as CodeMirror reads them). */
const PUNCTUATION: Readonly<Record<number, string>> = {
  59: ";:",
  61: "=+",
  173: "-_",
  186: ";:",
  187: "=+",
  188: ",<",
  189: "-_",
  190: ".>",
  191: "/?",
  192: "`~",
  219: "[{",
  220: "\\|",
  221: "]}",
  222: "'\"",
};

/** The character key at `keyCode`, unshifted or shifted: a digit, a letter, a punctuation mark. */
function keyAt(code: number, shifted: boolean): string | undefined {
  if (code >= 48 && code <= 57) return shifted ? ")!@#$%^&*("[code - 48] : String(code - 48);
  if (code >= 96 && code <= 105) return String(code - 96);
  if (code >= 106 && code <= 111) return "*+,-./"[code - 106];
  if (code >= 65 && code <= 90) return String.fromCharCode(shifted ? code : code + 32);
  return PUNCTUATION[code]?.[shifted ? 1 : 0];
}

/** Old names some browsers give `KeyboardEvent.key`, and the names CodeMirror uses for them. */
const RENAMED: Readonly<Record<string, string>> = {
  Esc: "Escape",
  Del: "Delete",
  Left: "ArrowLeft",
  Right: "ArrowRight",
  Up: "ArrowUp",
  Down: "ArrowDown",
};

/**
 * The names a `keydown` goes by, in the form `strokeOf` writes a key and in the order CodeMirror
 * tries them: the modifiers held (`Alt`, `Ctrl`, `Meta`, `Shift`), then the key. A character
 * carries Shift in itself (`Ctrl-(`); under Ctrl, Alt or Meta it also goes by its unshifted key
 * with Shift (`Ctrl-Shift-9`), except Ctrl+Alt on Windows (AltGr) and Alt alone on a Mac (a typed
 * character). None while an input method composes.
 */
export function strokesOf(event: KeyboardEvent, platform: string): string[] {
  if (event.isComposing || event.keyCode === 229) return [];
  const mac = /Mac|iPhone|iPad|iPod/.test(platform);
  // On a Mac, `key` does not show Shift under Cmd+Shift.
  const ignoreKey =
    (mac && event.metaKey && event.shiftKey && !event.ctrlKey && !event.altKey) ||
    event.key === "Unidentified";
  const key =
    (!ignoreKey && event.key) ||
    keyAt(event.keyCode, event.shiftKey) ||
    event.key ||
    "Unidentified";
  const name = RENAMED[key] ?? key;
  const stroke = (key: string, shift: boolean) =>
    [
      ...(event.altKey ? ["Alt"] : []),
      ...(event.ctrlKey ? ["Ctrl"] : []),
      ...(event.metaKey ? ["Meta"] : []),
      ...(shift && event.shiftKey ? ["Shift"] : []),
      key,
    ].join("-");
  const char = [...name].length === 1 && name !== " ";
  const strokes = [stroke(name, !char)];
  const base = keyAt(event.keyCode, false);
  if (
    char &&
    (event.altKey || event.ctrlKey || event.metaKey) &&
    !(/Win/.test(platform) && event.ctrlKey && event.altKey) &&
    !(mac && event.altKey && !(event.ctrlKey || event.metaKey)) &&
    base !== undefined &&
    base !== name
  ) {
    strokes.push(stroke(base, true));
    const shifted = keyAt(event.keyCode, true);
    if (event.shiftKey && shifted !== undefined && shifted !== name && shifted !== base)
      strokes.push(stroke(shifted, false));
  } else if (char && event.shiftKey) strokes.push(stroke(name, true));
  return strokes;
}

/** The controls by the stroke of their key, for the list `keyed()` gives now; the first one wins. */
let byStroke: { list: readonly unknown[]; mac: boolean; map: Map<string, string> } | undefined;

/** The control that takes the reader's chord, any Enter with Ctrl or Meta (D115). */
const CHORD = "run";

/**
 * The control whose key `event` is, if any: of `keyed()`, the built-in ones before the site's;
 * none for a key that types or moves.
 */
export function controlOf(
  event: KeyboardEvent,
  platform: string = navigator.platform,
): string | undefined {
  const strokes = strokesOf(event, platform);
  if (strokes.length === 0) return undefined;
  const list = keyed();
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey))
    return list.some(({ name }) => name === CHORD) ? CHORD : undefined;
  const [first] = strokes;
  if (first === undefined || typesOrMoves(first)) return undefined;
  const mac = /Mac|iPhone|iPad|iPod/.test(platform);
  if (byStroke?.list !== list || byStroke.mac !== mac) {
    const map = new Map<string, string>();
    for (const { name, key } of list) {
      const stroke = strokeOf(key, mac);
      if (stroke !== undefined && !map.has(stroke)) map.set(stroke, name);
    }
    byStroke = { list, mac, map };
  }
  const { map } = byStroke;
  for (const stroke of strokes) {
    const name = map.get(stroke);
    if (name !== undefined) return name;
  }
  return undefined;
}

/**
 * `EditorOptions.onKey` for a playground: presses the control a key press names, with the event,
 * and says whether there was one; the editor then does nothing else with the key.
 */
export const keyPresser =
  (pg: PlaygroundCore) =>
  (event: KeyboardEvent): boolean => {
    const name = controlOf(event);
    if (name === undefined) return false;
    void pressControl(pg, name, event);
    return true;
  };
