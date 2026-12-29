// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a page shows of a package's outputs (docs/plan.md D174; docs/protocol.md §5.1): an output,
 * a part of one (`run.figures`), or a group of them. One module for the view, the build and the
 * kit, so that each reads a name the same way. A page whose package has no groups and that names
 * whole outputs only does not load it.
 *
 * What this version cannot read of a part or of a group is gone from the manifest before it comes
 * here (`readManifest`).
 */
import { applyItems } from "./items.ts";
import type { OutputGroup } from "./manifest.ts";
import type { Item, OutputPart } from "./outputs.ts";
import type { PartView } from "./part-views.ts";

/** The declarations a name is read against: a manifest, or what a page knows of one. */
export interface Arranged {
  readonly outputs: readonly {
    readonly id: string;
    readonly parts?: readonly OutputPart[] | undefined;
  }[];
  readonly groups?: readonly OutputGroup[] | undefined;
}

/** One output as it is shown: all of its items, those of the parts named, or those of one part in its view. */
export interface Shown {
  readonly output: string;
  readonly parts?: readonly OutputPart[] | undefined;
  /** How the items are drawn, if in another way than in the whole output. */
  readonly view?: PartView | undefined;
  /**
   * Of the output's items, those shown (`partItems`). Asked again as the output grows, it reads
   * only what came since.
   */
  items(all: readonly Item[]): readonly Item[];
}

/** What names stand for, and the names the package does not declare. */
export interface Arrangement {
  /** Each output once, where it is first named, and beside it each of its parts with a view. */
  readonly shown: readonly Shown[];
  readonly unknown: readonly string[];
}

/**
 * Reads names, in order: an output's id, `<output>.<part>`, or a group's id, which stands for the
 * names it shows. An output named twice is shown once, at its first place, with the parts of
 * both; its parts together keep the run's order. An output named whole is whole. A part with a view
 * is apart from all of them, since the same items are drawn in another way there.
 */
export function arrange(declared: Arranged, names: readonly string[]): Arrangement {
  /** By the output's id, or by the whole name of a part with a view. */
  const shown = new Map<string, { output: string; parts?: OutputPart[]; view?: PartView }>();
  const unknown: string[] = [];
  for (const name of names.flatMap((n) => declared.groups?.find((g) => g.id === n)?.shows ?? [n])) {
    const [id = "", part, ...more] = name.split(".");
    const output = declared.outputs.find((o) => o.id === id);
    const cut = output?.parts?.find((p) => p.id === part);
    if (!output || (part !== undefined && !cut) || more.length > 0) unknown.push(name);
    else if (!cut) shown.set(id, { output: id });
    else if (cut.view) shown.set(name, { output: id, parts: [cut], view: cut.view });
    else if (!shown.has(id)) shown.set(id, { output: id, parts: [cut] });
    else if (!shown.get(id)?.parts?.includes(cut)) shown.get(id)?.parts?.push(cut);
  }
  return {
    shown: [...shown.values()].map((one) => ({
      ...one,
      items: one.parts ? reader(one.parts) : (all) => all,
    })),
    unknown,
  };
}

/** Whether `part` takes `item`: by its kind, and a `text/x-ansi` item also by its stream. */
function takesItem(part: OutputPart, item: Item): boolean {
  if (!part.kinds.includes(item.kind)) return false;
  if (part.stream === undefined || item.kind !== "text/x-ansi") return true;
  return (item.data as { stream?: unknown } | undefined)?.stream === part.stream;
}

/**
 * What a text that grows from `before` to `after` gained, as an item of its own: nothing where they
 * are the same item, undefined where one is not the other's start.
 */
function gained(before: Item, after: Item | undefined): Item[] | undefined {
  if (before === after) return [];
  const text = (before.data as { text?: unknown } | undefined)?.text;
  const { stream, text: grown } = (after?.data ?? {}) as { stream?: unknown; text?: unknown };
  if (typeof text !== "string" || typeof grown !== "string" || !grown.startsWith(text))
    return undefined;
  const rest: Item = { kind: "text/x-ansi", data: { stream, text: grown.slice(text.length) } };
  // Only items that print and do nothing else are joined.
  return [before, after as Item].every((item) => applyItems([item], [rest]).length === 1)
    ? [rest]
    : undefined;
}

/**
 * Reads the items that these parts take of one output, again and again as it grows: a program that
 * prints much sends many lists, each the one before with more at its end, or with a last text that
 * goes on. What was shown stays, and only what came since is read and added to it.
 */
function reader(parts: readonly OutputPart[]): Shown["items"] {
  const taken = (item: Item) => parts.some((part) => takesItem(part, item));
  let read: readonly Item[] = [];
  let shown: readonly Item[] = [];
  return (all) => {
    if (all === read) return shown;
    const before = read;
    read = all;
    // Nothing is left out: the items as they are, no text put together again.
    if (all.every(taken)) {
      shown = all;
      return shown;
    }
    const last = before[before.length - 1];
    const more = last ? gained(last, all[before.length - 1]) : [];
    const goesOn = more && before.slice(0, -1).every((item, i) => item === all[i]);
    const fresh = (goesOn ? [...more, ...all.slice(before.length)] : all).filter(taken);
    if (!goesOn) shown = applyItems([], fresh);
    else if (fresh.length > 0) shown = applyItems(shown, fresh);
    return shown;
  };
}

/**
 * The items of an output that these of its parts take, in the run's order, read as the output's own
 * are (`applyItems`): what stood between two of them is gone. With no `parts`, all.
 */
export const partItems = (
  parts: readonly OutputPart[] | undefined,
  items: readonly Item[],
): readonly Item[] => (parts ? reader(parts)(items) : items);

/** A name a page may show, and its title. */
export interface OutputTab {
  readonly id: string;
  readonly title: string;
}

/** The declarations with their titles, as a manifest and a page have them. */
export interface Titled extends Arranged {
  readonly outputs: readonly (OutputTab & Arranged["outputs"][number])[];
}

/** The groups that stand at this output's place: it is the first they show, whole or a part of it, in the package's order. */
const groupsAt = ({ outputs, groups = [] }: Arranged, id: string): OutputGroup[] =>
  groups.filter(({ shows }) => {
    const shown = shows.map((name) => name.split(".")[0]);
    return outputs.find((o) => shown.includes(o.id))?.id === id;
  });

/**
 * The tabs of a playground that names none, and what a pane that names none shows first: the
 * outputs in the package's order, each group at the place of the first output it shows, instead
 * of the outputs it shows whole.
 */
export function defaultTabs(declared: Arranged): string[] {
  const grouped = new Set(declared.groups?.flatMap((g) => g.shows));
  return declared.outputs.flatMap(({ id }) => [
    ...groupsAt(declared, id).map((g) => g.id),
    ...(grouped.has(id) ? [] : [id]),
  ]);
}

/**
 * The names of `wanted` that the package declares, with their titles, in the package's order: a
 * group before the first output it shows, an output before its parts. A name it does not declare is
 * left out.
 */
export function tabsOf(declared: Titled, wanted: readonly string[]): OutputTab[] {
  return declared.outputs
    .flatMap((o): OutputTab[] => [
      ...groupsAt(declared, o.id),
      o,
      ...(o.parts ?? []).map((part) => ({
        id: `${o.id}.${part.id}`,
        title: part.title,
      })),
    ])
    .filter((tab) => wanted.includes(tab.id))
    .map(({ id, title }) => ({ id, title }));
}

/** The titles of what the names stand for, in their order: a group's own; none for an unknown name. */
export const titlesOf = (declared: Titled, names: readonly string[]): string[] =>
  names.flatMap((name) => tabsOf(declared, [name]).map((tab) => tab.title));

/** What one output shows, as a page names it: `run`, or `run.stdout run.stderr`. */
export const nameOf = ({ output, parts }: Pick<Shown, "output" | "parts">): string =>
  parts ? parts.map((part) => `${output}.${part.id}`).join(" ") : output;

/** The names in an attribute's words: `run proof` is two. */
export const namesIn = (words: string): string[] => words.split(/\s+/).filter(Boolean);
