// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The copies of a playground's outputs that a build writes beside its code (docs/plan.md D86): what
 * a reader with no script has, and what keeps the outputs' place until the element mounts. Each is
 * `<div slot="output-<name>" class="pg-static-output">`, which the pane of that name shows while it
 * is empty. Pure strings, no DOM; one module for `renderStatic` and `precompute`.
 */
import type { Manifest } from "../protocol/manifest.ts";
import type { Item } from "../protocol/outputs.ts";
import { arrange, defaultTabs, nameOf, namesIn, tabsOf } from "../protocol/parts.ts";
import { escapeText, type ItemsHtmlOptions, itemsToHtml } from "./items-html.ts";

/** What a package's manifest says of its outputs. */
export type DeclaredOutputs = Pick<Manifest, "outputs" | "groups">;

/** An output's items, computed in advance. */
export interface ComputedOutput {
  readonly output: string;
  readonly items: readonly Item[];
}

export interface OutputCopiesOptions extends ItemsHtmlOptions {
  /** What the package declares; none: a copy for each output, as for a package with no groups. */
  declared?: DeclaredOutputs | undefined;
  /** The element's `tabs`: the element shows the first of them when it mounts. */
  tabs?: string | undefined;
  /** Whether the page has its own copy of this name, which it keeps. */
  has?(name: string): boolean;
}

/** The name of the tab an element with these `tabs` shows first, if it has any. */
function firstTab(declared: DeclaredOutputs, tabs = ""): string | undefined {
  const words = namesIn(tabs);
  if (words.length === 1 && words[0] === "none") return undefined;
  const all = words.length === 0 || (words.length === 1 && words[0] === "all");
  return tabsOf(declared, all ? defaultTabs(declared) : words)[0]?.id;
}

/**
 * The copies of `outputs`, in their order. Where the element first shows a group or a part (D174),
 * that copy comes before the others: the part's items, or a section with its title for each output
 * of the group that has items, in place of the copies of those outputs.
 */
export function outputCopies(
  outputs: readonly ComputedOutput[],
  options: OutputCopiesOptions = {},
): string {
  const { declared = { outputs: [] }, tabs, has } = options;
  const copy = (name: string, html: string): string => {
    const safe = name.replace(/[^a-z0-9.-]/g, "");
    return has?.(safe) ? "" : `<div slot="output-${safe}" class="pg-static-output">${html}</div>`;
  };
  const first = firstTab(declared, tabs);
  const { shown } = arrange(declared, first === undefined ? [] : [first]);
  const sections = shown.flatMap((one) => {
    const items = outputs.find((o) => o.output === one.output)?.items ?? [];
    const html = itemsToHtml(one.items(items), options);
    const title = tabsOf(declared, namesIn(nameOf(one))).map((tab) => tab.title);
    return html === "" ? [] : [{ one, html, title: title.join(", ") }];
  });
  if (first === undefined || sections.length === 0 || declared.outputs.some((o) => o.id === first))
    return outputs.map((o) => copy(o.output, itemsToHtml(o.items, options))).join("");
  const whole = new Set(shown.flatMap(({ output, parts }) => (parts ? [] : [output])));
  return (
    copy(
      first,
      sections
        .map(({ html, title }) =>
          shown.length === 1
            ? html
            : `<div class="pg-section"><div class="pg-section-title">${escapeText(title)}</div>${html}</div>`,
        )
        .join(""),
    ) +
    outputs
      .filter((o) => !whole.has(o.output))
      .map((o) => copy(o.output, itemsToHtml(o.items, options)))
      .join("")
  );
}
