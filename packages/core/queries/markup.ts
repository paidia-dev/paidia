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

/** A block of code as the nodes hold it: a last line break is the block's, not the code's. */
const inBlock = (text: string) => text.replace(/\n$/, "");

/**
 * Puts what `paint` makes of a fence in the nodes: found by its text, as the sink keeps no class. Those with
 * the same text come in the order of the words, so that each has its own label.
 */
function painted(nodes: DocumentFragment, fences: readonly Tokens.Code[], paint: Paint): void {
  /** The labels of each text, the first last. */
  const labels = new Map<string, (string | undefined)[]>();
  for (const { text, lang } of fences.toReversed()) {
    const code = inBlock(text);
    const same = labels.get(code);
    if (same) same.push(lang);
    else labels.set(code, [lang]);
  }
  for (const element of nodes.querySelectorAll("pre > code")) {
    const code = inBlock(element.textContent ?? "");
    const label = labels.get(code)?.pop();
    const made = label ? paint(label, code) : undefined;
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
  const fences: Tokens.Code[] = [];
  const nodes = toNodes(
    parts
      .map((p) =>
        p.kind === "plaintext"
          ? `<p>${escapeHtml(p.value).replace(/\n/g, "<br>")}</p>`
          : marked.parse(p.value, {
              async: false,
              walkTokens: (token) => {
                if (token.type === "code") fences.push(token as Tokens.Code);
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
