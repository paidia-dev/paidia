// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The copies of a playground's outputs that a build writes beside its code (docs/plan.md D86): what
 * a reader with no script has, and what keeps the outputs' place until the element mounts. Each is
 * `<div slot="output-<name>" class="pg-static-output">`, which the pane of that name shows while it
 * is empty. Pure strings, no DOM; one module for `renderStatic` and `precompute`.
 */
import type { Manifest } from "../protocol/manifest.ts";
import type { Item } from "../protocol/outputs.ts";
import {
  arrange,
  defaultTabs,
  nameOf,
  namesIn,
  type OutputTab,
  tabsOf,
} from "../protocol/parts.ts";
import { escapeText, type ItemsHtmlOptions, itemsToHtml, roomOf } from "./items-html.ts";

/** What a package's manifest says of its outputs. */
export type DeclaredOutputs = Pick<Manifest, "outputs" | "groups">;

/** An output's items, computed in advance. */
export interface ComputedOutput {
  readonly output: string;
  readonly items: readonly Item[];
}

export interface OutputCopiesOptions extends Omit<ItemsHtmlOptions, "view"> {
  /** What the package declares; none: a copy for each output, as for a package with no groups. */
  declared?: DeclaredOutputs | undefined;
  /** The element's `tabs`: the element shows the first of them when it mounts, so its copy comes first. */
  tabs?: string | undefined;
  /** Whether the page has its own copy of this name, which it keeps. */
  has?(name: string): boolean;
}

/** What a package declares that nobody asked: the outputs there are. */
const asDeclared = (outputs: readonly ComputedOutput[]): DeclaredOutputs => ({
  outputs: outputs.map(({ output }) => ({ id: output, title: output, triggers: [], kinds: [] })),
});

/** The tabs of an element whose attribute `tabs` says this; without tests none that answers them, unless it is named (D193). */
function tabsFor(declared: DeclaredOutputs, tabs = "", tested = true): OutputTab[] {
  const words = namesIn(tabs);
  if (words.length === 1 && words[0] === "none") return [];
  if (words.length > 1 || (words.length === 1 && words[0] !== "all"))
    return tabsOf(declared, words);
  const all = { ...declared, outputs: declared.outputs.filter((o) => tested || !o.tests) };
  return tabsOf(all, defaultTabs(all));
}

/**
 * The room of the tabs, by their titles: on a phone they may take a second row, and the page below would move
 * (D80). One tab or none takes the row that the sheet keeps for every playground.
 */
export function tabsRoom(
  declared: DeclaredOutputs,
  tabs: string | undefined,
  tested: boolean,
): string {
  const all = tabsFor(declared, tabs, tested);
  return all.length < 2
    ? ""
    : `<div class="pg-tabs-room">${all.map(({ title }) => roomOf(title)).join("")}</div>`;
}

/**
 * The copies of `outputs`, in their order, but first the one that the element shows when it mounts: a
 * page draws the first copy. Of an output with no items that one is empty. Where the element first shows
 * a group or a part (D174) it is the part's items, or a section with its title for each output
 * of the group that has items, in place of the copies of those outputs.
 */
export function outputCopies(
  outputs: readonly ComputedOutput[],
  options: OutputCopiesOptions = {},
): string {
  const { declared = asDeclared(outputs), tabs, has } = options;
  const copy = (name: string, html: string): string => {
    const safe = name.replace(/[^a-z0-9.-]/g, "");
    return has?.(safe) ? "" : `<div slot="output-${safe}" class="pg-static-output">${html}</div>`;
  };
  const first = tabsFor(declared, tabs)[0]?.id;
  const { shown } = arrange(declared, first === undefined ? [] : [first]);
  const sections = shown.flatMap((one) => {
    const items = outputs.find((o) => o.output === one.output)?.items ?? [];
    const html = itemsToHtml(one.items(items), { ...options, view: one.view });
    const title = tabsOf(declared, namesIn(nameOf(one))).map((tab) => tab.title);
    return html === "" ? [] : [{ one, html, title: title.join(", ") }];
  });
  const all = (list: readonly ComputedOutput[]) =>
    list.map((o) => copy(o.output, itemsToHtml(o.items, options))).join("");
  if (first !== undefined && declared.outputs.some((o) => o.id === first)) {
    const { items } = outputs.find((o) => o.output === first) ?? { items: [] };
    const others = outputs.filter((o) => o.output !== first);
    return outputs.length === 0 ? "" : all([{ output: first, items }, ...others]);
  }
  if (first === undefined || sections.length === 0) return all(outputs);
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
    ) + all(outputs.filter((o) => !whole.has(o.output)))
  );
}
