/**
 * A server's words for a reader (docs/plan.md D85): `Markup` as plain text
 * and as HTML made safe. Where there is a DOM the Markdown is rendered
 * (`marked`, loaded on first use) and sanitised (`../sanitize.ts`); with none
 * (Node, a worker) the HTML is the escaped plain text, which is also safe.
 */
import type { Markup } from "./shape.ts";

const escapeHtml = (text: string) =>
  text.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

/** A fence is markup, not words: a screen reader would say it. */
const withoutFences = (text: string) => text.replace(/^\s*```.*$/gm, "").trim();

const paragraphs = (parts: readonly Markup[]) =>
  parts.map((p) => `<p>${escapeHtml(p.value).replace(/\n/g, "<br>")}</p>`).join("\n");

/** The text a reader gets, and the same as safe HTML. */
export async function render(parts: readonly Markup[]): Promise<{ text: string; html: string }> {
  if (typeof document === "undefined") {
    return {
      text: parts
        .map((p) => withoutFences(p.value))
        .filter(Boolean)
        .join("\n\n"),
      html: paragraphs(parts),
    };
  }
  const [{ marked }, { sanitize }] = await Promise.all([
    import("marked"),
    import("../../kernel/sanitize.ts"),
  ]);
  const html = parts
    .map((p) =>
      p.kind === "plaintext"
        ? escapeHtml(p.value).replace(/\n/g, "<br>")
        : (marked.parse(p.value, { async: false }) as string),
    )
    .map(sanitize)
    .join("\n");
  const text = withoutFences(
    new DOMParser().parseFromString(html, "text/html").body.textContent ?? "",
  );
  return { text, html };
}
