/**
 * What a shell knows before its chunk is there (docs/plan.md D69): the code and
 * the templates from the element's children, and the empty answers.
 */
import { dedent, lineFeeds } from "../core/dedent.ts";
import type { Token } from "../core/highlight.ts";
import type { PlaygroundModel } from "../core/facade.ts";
import type { Live } from "../core/model/types.ts";
import { SHOWN_PARTS, type ShownPart } from "../data/attributes.ts";
import type { SiblingFile } from "../data/notes.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";

/** An example a page offers in the toolbar's menu. */
export interface ExampleItem {
  id: string;
  label: string;
  code: string;
}

/**
 * A template's text: its content when parsed from HTML, its own text when a framework made it
 * with a text child (the React and Preact wrappers, which use no HTML sink).
 */
export const templateContent = (template: HTMLTemplateElement) =>
  template.content.textContent || template.textContent || "";

/** The code each element had when it was first seen, by element (D123). */
const parsed = new WeakMap<Element, string>();

/**
 * Keeps the element's code as the page's markup gave it: what `autorun` runs, whatever a framework
 * does to the children before the chunk loads. While the parser is still reading, at the end of
 * the document; no hash here, so that `define.js` stays small.
 */
export function noteParsed(host: Element): void {
  if (parsed.has(host)) return;
  const note = () => parsed.has(host) || parsed.set(host, codeOf(host));
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", note, { once: true });
  else note();
}

/** The code `noteParsed` kept; undefined if it was not asked for yet. */
export const parsedOf = (host: Element): string | undefined => parsed.get(host);

/** The text of the first `<template data-role>` child, dedented; undefined if there is none or it is empty. */
export function templateText(host: Element, role: string): string | undefined {
  const template = host.querySelector(`:scope > template[data-${role}]`);
  if (!(template instanceof HTMLTemplateElement)) return undefined;
  return dedent(templateContent(template)) || undefined;
}

/**
 * An exercise's hints (D172): the text of each `<template data-hint>` child, in order, dedented;
 * undefined if there is none or each is empty.
 */
export function hintsOf(host: Element): string[] | undefined {
  const texts = [...host.querySelectorAll(":scope > template[data-hint]")].flatMap((t) =>
    t instanceof HTMLTemplateElement ? dedent(templateContent(t)) || [] : [],
  );
  return texts.length > 0 ? texts : undefined;
}

/**
 * The hidden parts that stand fixed beside the code (D197): the words of the attribute `shown`, and
 * the part of each template that carries the flag `data-shown`, in the order of `SHOWN_PARTS`.
 */
export function shownOf(host: Element): ShownPart[] {
  const words = (host.getAttribute("shown") ?? "").split(/\s+/);
  return SHOWN_PARTS.filter(
    (part) =>
      words.includes(part) || host.querySelector(`:scope > template[data-${part}][data-shown]`),
  );
}

/**
 * The page's `<template data-after>` (while the attribute `notes` is on, or `after` is shown: the
 * text is then on the page, D197) and each `<template data-file="<path>">` (D96), as they are,
 * while the attribute `notes` is on (`on`): they hide code a run evaluates, so content gives them
 * only with the flag the site's build allows. Off, or with no such template, none.
 */
export function notePartsOf(
  host: Element,
  on: boolean,
): { after: string | undefined; files: SiblingFile[] | undefined } {
  const after = host.querySelector(":scope > template[data-after]");
  const files = [...host.querySelectorAll(":scope > template[data-file]")].flatMap((t) =>
    t instanceof HTMLTemplateElement
      ? [{ name: t.getAttribute("data-file") ?? "", text: templateContent(t) }]
      : [],
  );
  return {
    after:
      (on || shownOf(host).includes("after")) && after instanceof HTMLTemplateElement
        ? templateContent(after)
        : undefined,
    files: on && files.length > 0 ? files : undefined,
  };
}

/** The `<template data-example data-label="…">` children, as a menu's entries. */
export function exampleTemplates(host: Element): ExampleItem[] {
  const found: ExampleItem[] = [];
  for (const template of host.querySelectorAll(":scope > template[data-example]")) {
    if (!(template instanceof HTMLTemplateElement)) continue;
    found.push({
      id: template.dataset["id"] ?? `t${found.length}`,
      label: template.dataset["label"] ?? `Example ${found.length + 1}`,
      code: dedent(templateContent(template)),
    });
  }
  return found;
}

/**
 * The `<pre>` that holds the code (docs/plan.md D80): the element's own child, which the element
 * only reads.
 */
export function preOf(host: Element): HTMLPreElement | undefined {
  const pre = host.querySelector(":scope > pre:not(.pg-fixed)");
  return pre instanceof HTMLPreElement ? pre : undefined;
}

/**
 * The element's own text: a child that fills a slot (an icon in Run, D106), a comment and a
 * template (a framework's holds its text as a child) are not code.
 */
function plainText(host: Element): string {
  return [...host.childNodes]
    .filter((node) =>
      node instanceof Element
        ? !node.hasAttribute("slot") && node.localName !== "template"
        : !(node instanceof Comment),
    )
    .map((node) => node.textContent ?? "")
    .join("");
}

/** The code the element's `<pre><code>`, a `<template data-code>` or its text gives, with `lineFeeds()`. */
export function codeOf(host: Element): string {
  const pre = preOf(host);
  // A `<pre>` is exact text; the one newline a generator ends it with is not a line.
  if (pre)
    return lineFeeds((pre.querySelector(":scope > code") ?? pre).textContent ?? "").replace(
      /\n$/,
      "",
    );
  return templateText(host, "code") ?? dedent(plainText(host));
}

/**
 * The colouring the page's own `<pre>` carries (the build's, D80): the spans' offsets in the code
 * and their classes, so a view with no editor keeps it without loading the highlighter (D112).
 */
export function colouredOf(host: Element): { code: string; tokens: Token[] } | undefined {
  const pre = preOf(host);
  const code = pre?.querySelector(":scope > code") ?? pre;
  if (!code) return undefined;
  const tokens: Token[] = [];
  let at = 0;
  for (const node of code.childNodes) {
    const text = node.textContent ?? "";
    if (node instanceof Element && node.localName === "span" && node.className !== "")
      tokens.push({ from: at, to: at + text.length, classes: node.className });
    at += text.length;
  }
  const whole = code.textContent ?? "";
  return tokens.length > 0 ? { code: whole.replace(/\n$/, ""), tokens } : undefined;
}

/** The language a `language-x` class of the `<code>` (or `<pre>`) names. */
export function languageClass(pre: Element | undefined): string | undefined {
  for (const node of [pre?.querySelector(":scope > code"), pre])
    for (const name of node?.classList ?? []) {
      const found = /^(?:language|lang)-([A-Za-z0-9_+#.-]+)$/.exec(name);
      if (found) return found[1];
    }
  return undefined;
}

/** The element's `language`, else the class of its `<pre><code>`. */
export function languageOf(host: Element): string | undefined {
  return host.getAttribute("language") ?? languageClass(preOf(host));
}

/** An output that has shown nothing. */
export function idleSnapshot(output: string): OutputSnapshot {
  return { snapshot: 1, output, language: "", items: [], status: "idle" };
}

/** `live`'s words: `shown` (also none), `all`, `none`, or the outputs' ids. */
export function liveOf(list: readonly string[] = []): Live {
  if (list.length === 0) return "shown";
  const [one] = list;
  if (list.length === 1 && (one === "shown" || one === "all" || one === "none")) return one;
  return [...list];
}

/** `storage`'s attribute: one of its words, else `none`. */
export function storageOf(value: string | null): "none" | "local" | "session" | "indexeddb" {
  return value === "local" || value === "session" || value === "indexeddb" ? value : "none";
}

/** Whether a value is a playground model. */
export function isModel(value: unknown): value is PlaygroundModel {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as PlaygroundModel).subscribe === "function" &&
    typeof (value as PlaygroundModel).run === "function"
  );
}
