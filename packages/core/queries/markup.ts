/**
 * A server's words for a reader (docs/plan.md D85): `Markup` as plain text, as nodes made
 * safe and as their HTML. Where there is a DOM the Markdown is rendered (`marked`) and made into
 * nodes by the kernel's one HTML sink (`htmlSink`), both loaded on first use; when one does not
 * load, the nodes are the words as text. With no DOM (Node, a worker) there are no nodes. Without
 * the sink the HTML is the escaped words, which is also safe.
 * A fence of code can be coloured in the nodes: with nodes again, after the sink has cleaned them (D227).
 * With `sandbox.markup: "text"` the switch's page chunk shows the Markdown as the text it is and
 * `marked` is never loaded (D122).
 */
import type { Tokens } from "marked";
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

/** The nodes to show for the code of a fence with the info string `label`; none leaves it as it is. */
export type Paint = (label: string, code: string) => Node | undefined;

/** Puts what `paint` makes of a fence in the nodes: found by its text, as the sink keeps no class. */
function painted(nodes: DocumentFragment, fences: ReadonlyMap<string, string>, paint: Paint): void {
  for (const element of nodes.querySelectorAll("pre > code")) {
    const code = (element.textContent ?? "").replace(/\n$/, "");
    const label = fences.get(code);
    const made = label === undefined ? undefined : paint(label, code);
    if (made) element.replaceChildren(made);
  }
}

/**
 * The text a reader gets, and the same as safe nodes and HTML. `foreign`: the server belongs to a
 * foreign package or answers about a foreign document, so its words are text (D115). `paint` is asked
 * for each fence, for the nodes alone.
 */
export async function render(
  parts: readonly Markup[],
  foreign = false,
  paint?: Paint,
): Promise<Rendered> {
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
  const fences = new Map<string, string>();
  const nodes = toNodes(
    parts
      .map((p) =>
        p.kind === "plaintext"
          ? escapeHtml(p.value).replace(/\n/g, "<br>")
          : marked.parse(p.value, {
              async: false,
              walkTokens: (token) => {
                const { type, lang, text } = token as Tokens.Code;
                if (type === "code" && lang) fences.set(text, lang);
              },
            }),
      )
      .join("\n"),
    { foreign },
  );
  const rendered = { text: withoutFences(nodes.textContent ?? ""), nodes, html: htmlOf(nodes) };
  if (paint && !foreign) painted(nodes, fences, paint);
  return rendered;
}
