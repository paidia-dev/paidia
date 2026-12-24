/**
 * The session's hover in the editor (docs/plan.md D85): a tooltip with the
 * server's words as nodes made safe (D111), and the plain text for a screen reader
 * (Control or Command+I).
 */
import { hoverTooltip } from "@codemirror/view";
import type { EditorView } from "@codemirror/view";
import { render } from "../queries/markup.ts";
import { positionAt } from "./code.ts";
import { linkOf } from "./link.ts";

/** The hover at the cursor, as plain text; null when the editor has no session or the server says nothing. */
export async function hoverTextAtCursor(view: EditorView): Promise<string | null> {
  const link = linkOf(view);
  if (!link) return null;
  link.sync();
  const answer = await link.session
    .hover(positionAt(view.state.doc, view.state.selection.main.head), {
      signal: link.question("spoken hover"),
    })
    .catch(() => null);
  if (!answer) return null;
  return (await render(answer.contents, link.session.foreignMarkup())).text || null;
}

export const hoverExtension = hoverTooltip(async (view, pos) => {
  const link = linkOf(view);
  if (!link?.session.capabilities.hover) return null;
  const version = link.sync();
  const answer = await link.session
    .hover(positionAt(view.state.doc, pos), { signal: link.question("hover") })
    .catch(() => null);
  if (!answer) return null;
  const nodes = await link.documentation(answer.contents);
  const from = answer.range ? link.place(version, answer.range.start, 1) : null;
  const to = answer.range ? link.place(version, answer.range.end, -1) : null;
  return {
    pos: from ?? pos,
    end: to ?? pos,
    above: true,
    create: () => {
      const dom = document.createElement("div");
      dom.className = "cm-lsp-documentation";
      if (nodes) dom.append(nodes.cloneNode(true));
      return { dom };
    },
  };
});
