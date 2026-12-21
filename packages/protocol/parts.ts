// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a page shows of a package's outputs (docs/plan.md D174; docs/protocol.md §5.1): an output,
 * a part of one (`run.figures`), or a group of them. One module for the view, the build and the
 * kit, so that each reads a name the same way. A page whose package has no groups and that names
 * whole outputs only does not load it.
 *
 * A host checks of a part and of a group only that each has a name (`namedList`). What this version
 * cannot read of them, from a package written for a later one, is left out here: a key or a cut it
 * does not know, and those past the limits. The rest of the package is shown.
 */
import { applyItems } from "./items.ts";
import { type Item, kind, outputId, STREAMS } from "./outputs.ts";
import { array, type Infer, is, object, oneOf, optional, type Schema, string } from "./schema.ts";

/** At most this many parts an output is cut into. */
export const MAX_PARTS = 16;

/** At most this many groups a package offers, and outputs one shows. */
export const MAX_GROUPS = 8;
export const MAX_SHOWS = 16;

const title = /* @__PURE__ */ string({ minLength: 1, maxLength: 64 });

/**
 * A part of an output (D174): the items of these kinds, under a name of their own. A page shows it
 * alone as `<output>.<part>`; the program still runs once.
 */
export const outputPart = /* @__PURE__ */ object(
  {
    id: outputId,
    /** Its name where it is shown alone. */
    title,
    kinds: /* @__PURE__ */ array(kind),
    /** Of the `text/x-ansi` items, only this stream's. */
    stream: /* @__PURE__ */ optional(/* @__PURE__ */ oneOf(STREAMS)),
  },
  { strict: true },
);
export type OutputPart = Infer<typeof outputPart>;

/**
 * Outputs shown together under one name (D174), one below the other: what a page gets with one
 * element. In the playground's tabs a group stands in place of the outputs it shows
 * (`defaultTabs`), so a package declares one only where that is its best first view.
 */
export const outputGroup = /* @__PURE__ */ object(
  {
    /** Shares the outputs' namespace: `output="<id>"` names one or the other. */
    id: outputId,
    title,
    /** Ids of outputs, in the order they are drawn. */
    shows: /* @__PURE__ */ array(outputId, { maxItems: MAX_SHOWS, unique: true }),
  },
  { strict: true },
);
export type OutputGroup = Infer<typeof outputGroup>;

/** The declarations a name is read against: a manifest, or what a page knows of one. */
export interface Arranged {
  readonly outputs: readonly {
    readonly id: string;
    readonly parts?: readonly OutputPart[] | undefined;
  }[];
  readonly groups?: readonly OutputGroup[] | undefined;
}

/** One output as it is shown: all of its items, or those of the parts named. */
export interface Shown {
  readonly output: string;
  readonly parts?: readonly OutputPart[] | undefined;
  /**
   * Of the output's items, those shown (`partItems`). Asked again as the output grows, it reads
   * only what came since.
   */
  items(all: readonly Item[]): readonly Item[];
}

/** What names stand for, and the names the package does not declare. */
export interface Arrangement {
  /** Each output once, where it is first named. */
  readonly shown: readonly Shown[];
  readonly unknown: readonly string[];
}

/** What of a package's list this version reads: of the first `max`, the first of each id that fits. */
const readable = <T extends { readonly id: string }>(
  schema: Schema<T>,
  max: number,
  list: readonly T[] = [],
): T[] =>
  list
    .slice(0, max)
    .filter((one) => is(schema, one))
    .filter((one, index, read) => read.findIndex((o) => o.id === one.id) === index);

/** The groups this version reads. An output keeps its name: a group of the same id is none. */
const groupsOf = (declared: Arranged): OutputGroup[] =>
  readable(outputGroup, MAX_GROUPS, declared.groups).filter(
    (group) => !declared.outputs.some((o) => o.id === group.id),
  );

/**
 * Reads names, in order: an output's id, `<output>.<part>`, or a group's id, which stands for the
 * outputs it shows. An output named twice is shown once, at its first place, with the parts of
 * both; its parts together keep the run's order. An output named whole is whole.
 */
export function arrange(declared: Arranged, names: readonly string[]): Arrangement {
  const groups = groupsOf(declared);
  const shown = new Map<string, OutputPart[] | undefined>();
  const unknown: string[] = [];
  for (const name of names.flatMap((n) => groups.find((g) => g.id === n)?.shows ?? [n])) {
    const [id = "", part, ...more] = name.split(".");
    const output = declared.outputs.find((o) => o.id === id);
    const cut = readable(outputPart, MAX_PARTS, output?.parts).find((p) => p.id === part);
    if (!output || (part !== undefined && !cut) || more.length > 0) unknown.push(name);
    else if (!cut) shown.set(id, undefined);
    else if (!shown.has(id)) shown.set(id, [cut]);
    else if (!shown.get(id)?.includes(cut)) shown.get(id)?.push(cut);
  }
  return {
    shown: [...shown].map(([output, parts]) => ({
      output,
      ...(parts ? { parts } : {}),
      items: parts ? reader(parts) : (all) => all,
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
  const known = parts.filter((part) => is(outputPart, part));
  const taken = (item: Item) => known.some((part) => takesItem(part, item));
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

/** The groups that stand at this output's place: it is the first they show, in the package's order. */
const groupsAt = (declared: Arranged, id: string): OutputGroup[] =>
  groupsOf(declared).filter(
    ({ shows }) => declared.outputs.find((o) => shows.includes(o.id))?.id === id,
  );

/**
 * The tabs of a playground that names none, and what a pane that names none shows first: the
 * outputs in the package's order, each group at the place of the first output it shows, instead
 * of the outputs it shows.
 */
export function defaultTabs(declared: Arranged): string[] {
  const grouped = new Set(groupsOf(declared).flatMap((g) => g.shows));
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
      ...readable(outputPart, MAX_PARTS, o.parts).map((part) => ({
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
