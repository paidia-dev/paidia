/** The parts of the editor that a playground does without. */
import type { EditorAid } from "../../data/attributes.ts";
import type { Parts } from "./parts.ts";

/**
 * What the page turned off (`disable`), and the line numbers of a language whose text is not read by
 * lines (`editor.lineNumbers`, docs/plan.md D259).
 */
export function turnedOff(me: Parts): readonly EditorAid[] {
  const off = me.options.disable ?? [];
  const syntax = me.session.conn?.package.manifest.editor;
  if (syntax?.lineNumbers !== false || off.includes("line-numbers")) return off;
  return [...off, "line-numbers"];
}
