/**
 * A server's words for a reader (docs/plan.md D85): `Markup` as plain text, as nodes made
 * safe and as their HTML. Where there is a DOM the Markdown is rendered (`marked`) and made into
 * nodes by the kernel's one HTML sink (`htmlSink`), both loaded on first use; when one does not
 * load, the nodes are the words as text. With no DOM (Node, a worker) there are no nodes. Without
 * the sink the HTML is the escaped words, which is also safe.
 * With `sandbox.markup: "text"` the switch's page chunk shows the Markdown as the text it is and
 * `marked` is never loaded (D122).
 */
import { htmlSink, markupText } from "../../kernel/index.ts";
import type { Markup } from "./shape.ts";

const escapeHtml = (text: string) =>
  text.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

/** A fence is markup, not words: a screen reader would say it. */
const withoutFences = (text: string) => text.replace(/^\s*```.*$/gm, "").trim();

const paragraphs = (parts: readonly Markup[]) =>
  parts.map((p) => `<p>${escapeHtml(p.value).replace(/\n/g, "<br>")}</p>`).join("\n");

/** The words with no element of theirs: a paragraph for each part, of text and line breaks. */
function textNodes(parts: readonly Markup[]): DocumentFragment {
  const nodes = document.createDocumentFragment();
  for (const part of parts) {
    const paragraph = document.createElement("p");
    for (const [i, line] of part.value.split("\n").entries()) {
      if (i > 0) paragraph.append(document.createElement("br"));
      paragraph.append(line);
    }
    nodes.append(paragraph);
  }
  return nodes;
}

const asText = (parts: readonly Markup[], nodes: DocumentFragment | null): Rendered => ({
  text: parts
    .map((p) => withoutFences(p.value))
    .filter(Boolean)
    .join("\n\n"),
  nodes,
  html: paragraphs(parts),
});

const markdown = { load: () => import("marked").then((m) => m.marked) };

/** What a reader gets: the text, the nodes to show (null without a DOM) and their HTML. */
export interface Rendered {
  text: string;
  nodes: DocumentFragment | null;
  html: string;
}

/**
 * The text a reader gets, and the same as safe nodes and HTML. `foreign`: the server belongs to a
 * foreign package or answers about a foreign document, so its words are text (D115).
 */
export async function render(parts: readonly Markup[], foreign = false): Promise<Rendered> {
  const text = typeof document !== "undefined" && (await markupText());
  if (text) return text(parts);
  if (typeof document === "undefined") return asText(parts, null);
  const loaded = await Promise.all([markdown.load(), htmlSink()]).catch((error: unknown) => {
    console.error(
      "a server's Markdown is shown as text, since what renders it did not load:",
      error,
    );
  });
  if (!loaded) return asText(parts, textNodes(parts));
  const [marked, { toNodes, htmlOf }] = loaded;
  const nodes = toNodes(
    parts
      .map((p) =>
        p.kind === "plaintext"
          ? escapeHtml(p.value).replace(/\n/g, "<br>")
          : (marked.parse(p.value, { async: false }) as string),
      )
      .join("\n"),
    { foreign },
  );
  return { text: withoutFences(nodes.textContent ?? ""), nodes, html: htmlOf(nodes) };
}
