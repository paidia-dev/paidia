// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The markup switch's page side (docs/plan.md D122), loaded through the loader's guard the
 * first time a page whose value is `"text"` renders a server's Markdown: each part becomes a
 * paragraph of text nodes and line breaks, and the Markdown renderer is never fetched. Its HTML
 * is the same text, escaped. A default page loads none of this.
 */
import type { MarkupText, PageHooks } from "../switch.ts";

const escapeText = (text: string) =>
  text.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

const text: MarkupText = (parts) => {
  const nodes = document.createDocumentFragment();
  for (const part of parts) {
    const paragraph = document.createElement("p");
    part.value.split("\n").forEach((line, i) => {
      if (i > 0) paragraph.append(document.createElement("br"));
      paragraph.append(line);
    });
    nodes.append(paragraph);
  }
  return {
    // A fence is markup, not words: a screen reader would say it.
    text: parts
      .map((p) => p.value.replace(/^\s*```.*$/gm, "").trim())
      .filter(Boolean)
      .join("\n\n"),
    nodes,
    html: parts.map((p) => `<p>${escapeText(p.value).replace(/\n/g, "<br>")}</p>`).join("\n"),
  };
};

export const page = (): PageHooks => ({ markup: text });
