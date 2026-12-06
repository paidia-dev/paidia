/**
 * A server's words for a reader (docs/plan.md D85): `Markup` as plain text, as nodes made
 * safe and as their HTML. Where there is a DOM the Markdown is rendered (`marked`, loaded on
 * first use) and made into nodes by the kernel's one HTML sink (`toNodes`); with none (Node,
 * a worker) the HTML is the escaped plain text, which is also safe, and there are no nodes.
 * With `sandbox.markup: "text"` (D122) nothing is rendered: the Markdown is shown as the text it
 * is, in paragraphs made of text nodes, and `marked` is never loaded.
 */
import { htmlOf, settings, toNodes } from "../../kernel/index.ts";
import type { Markup } from "./shape.ts";

const escapeHtml = (text: string) =>
  text.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

/** A fence is markup, not words: a screen reader would say it. */
const withoutFences = (text: string) => text.replace(/^\s*```.*$/gm, "").trim();

const paragraphs = (parts: readonly Markup[]) =>
  parts.map((p) => `<p>${escapeHtml(p.value).replace(/\n/g, "<br>")}</p>`).join("\n");

/** The Markdown as text: a paragraph of text nodes and line breaks for each part. */
function textNodes(parts: readonly Markup[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const part of parts) {
    const paragraph = document.createElement("p");
    part.value.split("\n").forEach((line, i) => {
      if (i > 0) paragraph.append(document.createElement("br"));
      paragraph.append(line);
    });
    fragment.append(paragraph);
  }
  return fragment;
}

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
  if (typeof document === "undefined" || settings().sandbox.markup === "text") {
    return {
      text: parts
        .map((p) => withoutFences(p.value))
        .filter(Boolean)
        .join("\n\n"),
      nodes: typeof document === "undefined" ? null : textNodes(parts),
      html: paragraphs(parts),
    };
  }
  const { marked } = await import("marked");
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
