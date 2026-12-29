/**
 * What a shell knows before its chunk is there (docs/plan.md D69): the code and
 * the templates from the element's children, and the empty answers.
 */
import { dedent, lineFeeds } from "../core/dedent.ts";
import type { Token } from "../core/highlight.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import type { PlaygroundModel } from "../core/facade.ts";
import type { Live } from "../core/model/types.ts";
import { ATTRIBUTES, SHOWN_PARTS, type ShownPart } from "../data/attributes.ts";
import type { SiblingFile } from "../data/notes.ts";
import { readArgs } from "../data/page-args.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import type { Item } from "../protocol/outputs.ts";
import { plainCopy } from "./held.ts";
import { attributeValue } from "./read.ts";

/** An example a page offers in the toolbar's menu; one with no `label` is named by its place there. */
export interface ExampleItem {
  id: string;
  label?: string;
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

/** A `<template data-file>`: `data-from` and `data-output` say which playground makes it (D262). */
function fileOf(template: HTMLTemplateElement): SiblingFile {
  const { file = "", from, output } = template.dataset;
  return {
    name: file,
    text: templateContent(template),
    ...(from ? { from } : {}),
    ...(output ? { output } : {}),
  };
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
    t instanceof HTMLTemplateElement ? [fileOf(t)] : [],
  );
  return {
    after:
      (on || shownOf(host).includes("after")) && after instanceof HTMLTemplateElement
        ? templateContent(after)
        : undefined,
    files: on && files.length > 0 ? files : undefined,
  };
}

/** The attribute `notes`: the templates of notes, the text after the code and the files count (D96). */
export const notesOn = (host: Element): boolean => attributeValue(host, ATTRIBUTES, "notes");

/** The `<template data-example data-label="…">` children, as a menu's entries. */
export function exampleTemplates(host: Element): ExampleItem[] {
  const found: ExampleItem[] = [];
  for (const template of host.querySelectorAll(":scope > template[data-example]")) {
    if (!(template instanceof HTMLTemplateElement)) continue;
    const label = template.dataset["label"];
    found.push({
      id: template.dataset["id"] ?? `t${found.length}`,
      ...(label ? { label } : {}),
      code: dedent(templateContent(template)),
    });
  }
  return found;
}

/**
 * What a page set as `examples`, as a menu's entries: `id` its place in the list by default, `label`
 * also as `name`.
 */
export function examplesOf(
  given: readonly { id?: string | number; label?: string; name?: string; code: string }[],
): readonly ExampleItem[] {
  return plainCopy(
    given.map(({ id, label, name, code }, i) => ({
      id: String(id ?? i),
      ...((label ?? name) ? { label: label ?? name } : {}),
      code,
    })),
  );
}

/** What a page set as `messages`: its texts, each a string. */
export function textsOf(value: Readonly<Record<string, unknown>>): MessageOverrides | undefined {
  const texts = Object.entries(value).filter(([, text]) => typeof text === "string");
  return texts.length > 0 ? (Object.fromEntries(texts) as MessageOverrides) : undefined;
}

/**
 * The page's `<template>` children that are a property too, by the property (D225): what each says
 * while the property is not set. The element reads each again when it changes. The templates that are
 * no property (`data-code`, `data-notes`, `data-outputs`, `data-states`) are the implementation's.
 */
export const TEMPLATES = {
  setup: (host: Element) => templateText(host, "setup"),
  prelude: (host: Element) => templateText(host, "prelude"),
  tests: (host: Element) => templateText(host, "tests"),
  stdin: (host: Element) => templateText(host, "stdin"),
  args: (host: Element) => readArgs(templateText(host, "args") ?? ""),
  hints: (host: Element): readonly string[] | undefined => hintsOf(host),
  solution: (host: Element) => templateText(host, "solution"),
  afterCode: (host: Element) => notePartsOf(host, notesOn(host)).after,
  files: (host: Element): readonly SiblingFile[] | undefined =>
    notePartsOf(host, notesOn(host)).files,
  examples: (host: Element): readonly ExampleItem[] => exampleTemplates(host),
} as const;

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
  if (pre) return codeAs(host, (pre.querySelector(":scope > code") ?? pre).textContent ?? "");
  return templateText(host, "code") ?? codeAs(host, plainText(host));
}

/** The Run that a build drew in the still picture (D230), if `target` is in it. */
export function stillRun(host: Element, target: EventTarget | null): HTMLButtonElement | undefined {
  const found = target instanceof Element ? target.closest("button.pg-static-run") : null;
  return found?.parentElement === host ? (found as HTMLButtonElement) : undefined;
}

/**
 * Whether `target` is in what a reader uses of the still picture itself: its Run, or the folded code before the
 * program (D242). Neither loads the element, which would take it away under the pointer.
 */
export const inStill = (host: Element, target: EventTarget | null): boolean =>
  stillRun(host, target) !== undefined ||
  (target instanceof Element && target.closest(".pg-static-prelude")?.parentElement === host);

/** The attributes that say what a run runs, and the properties, which read the page's templates while unset. */
const PROGRAM = "base scope depends-on shown notes diff argv session remote variant".split(" ");
const PARTS = "prelude setup tests stdin args afterCode files".split(" ");

const sends = new WeakMap<Element, () => string | undefined>();

/** Records how a playground's implementation, which the shell does not hold, says what its model sends beside its code. */
export function trackSends(host: Element, now: () => string | undefined): void {
  sends.set(host, now);
}

/** The names of the playgrounds that `host` takes something of: those it builds on, and those that make its files (D262). */
const takenNames = (host: Element): string[] => [
  ...(host.getAttribute("depends-on")?.match(/\S+/g) ?? []),
  ...((host as { files?: readonly SiblingFile[] }).files?.flatMap(({ from }) => from ?? []) ?? []),
];

/** The elements of the host's root that have these ids. */
export function named(host: Element, ids: readonly string[]): Element[] {
  const root = host.getRootNode();
  return root instanceof Document || root instanceof ShadowRoot
    ? ids.flatMap((id) => (id && root.getElementById(id)) || [])
    : [];
}

/** The playgrounds that `host` takes something of, those there are: they load with it. */
export const takenBy = (host: Element): Element[] => named(host, takenNames(host));

/** A playground whose code a run takes, as a reader saw it (`programOf`). */
export interface Seen {
  /** None: a name (`takenNames`) that no playground of the page has. */
  readonly cell: Element | undefined;
  /** It was drawn: what the reader saw is what its model held. Else it is the page's own code. */
  readonly drawn: boolean;
  /** `programIn()` of it then. */
  readonly said: string;
  /** What its model sent beside its code then, of one that was drawn. */
  readonly beside: string | undefined;
}

/** All of `cell` that a run takes, as one text to compare. */
export function programIn(cell: Element, drawn: boolean): string {
  const { playground = {} } = cell as { playground?: object };
  const from = (drawn ? playground : cell) as Record<string, unknown>;
  return JSON.stringify([
    languageOf(cell),
    drawn ? from["code"] : codeOf(cell),
    PROGRAM.map((name) => cell.getAttribute(name)),
    PARTS.map((name) => from[name] ?? null),
  ]);
}

/**
 * What the reader sees that a press of the still picture's Run would run (D230): this playground, then every
 * one that it builds on or has a file of, near or far. The press counts for that, and for nothing written since.
 */
export function programOf(host: Element): Seen[] {
  const root = host.getRootNode() as Document | ShadowRoot;
  const cells = new Set<Element | undefined>([host]);
  // A set gives what is added while it is read.
  for (const cell of cells)
    for (const id of cell ? takenNames(cell) : [])
      cells.add(root.querySelector(`paidia-playground[id="${CSS.escape(id)}"]`) ?? undefined);
  return [...cells].map((cell) => {
    const drawn = cell?.shadowRoot?.firstChild != null;
    return {
      cell,
      drawn,
      said: cell ? programIn(cell, drawn) : "",
      beside: cell && drawn ? sends.get(cell)?.() : undefined,
    };
  });
}

/** What `codeOf()` gives once the page has written `text` where the element's code is. */
export function codeAs(host: Element, text: string): string {
  // A `<pre>` is exact text; the one newline a generator ends it with is not a line.
  return preOf(host) ? lineFeeds(text).replace(/\n$/, "") : dedent(text);
}

/** Whether each class is one of our own tokens': what the build writes, and no other highlighter. */
const ourToken = (names: string): boolean => /^pg-t-[a-z-]+(?: pg-t-[a-z-]+)*$/.test(names);

/**
 * The colouring the page's own `<pre>` carries (the build's, D80): the offsets in the code and the
 * classes of our own tokens' spans, inside a mark too, so a view with no editor keeps it without
 * loading the highlighter (D112). Other markup, such as another highlighter's spans, is text, which
 * the view colours itself (D230).
 */
export function colouredOf(host: Element): { code: string; tokens: Token[] } | undefined {
  const pre = preOf(host);
  const code = pre?.querySelector(":scope > code") ?? pre;
  if (!code) return undefined;
  const tokens: Token[] = [];
  let at = 0;
  const read = (parent: Node) => {
    for (const node of parent.childNodes) {
      // A comment is no part of its parent's text.
      if (node instanceof Comment) continue;
      const length = (node.textContent ?? "").length;
      if (node instanceof Element) {
        if (node.localName === "span" && ourToken(node.className))
          tokens.push({ from: at, to: at + length, classes: node.className });
        else {
          read(node);
          continue;
        }
      }
      at += length;
    }
  };
  read(code);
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

/**
 * The items a page gave an output, as the list was then (D225): what the page says of them it says of
 * these, and not of what it puts into its own list later.
 */
export const givenItems = (items: readonly Item[]): Item[] => [...items];

/** The same for a snapshot. */
export const givenSnapshot = <S extends OutputSnapshot>(snapshot: S): S => ({
  ...snapshot,
  items: givenItems(snapshot.items),
});

/** `live`'s words: `shown` (also none), `all`, `none`, or the outputs' ids. */
export function liveOf(list: readonly string[] = []): Live {
  if (list.length === 0) return "shown";
  const [one] = list;
  if (list.length === 1 && (one === "shown" || one === "all" || one === "none")) return one;
  return [...list];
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
