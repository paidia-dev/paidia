// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A program's state as memory cells (docs/protocol.md §5.3, docs/plan.md D271): registers as boxes, a vector or an
 * array as a row of boxes that touch, a stack as places on each other, and names with an arrow at what is pointed at.
 * It gives a small tree, which the pane makes nodes of (`view/items/view-cells.ts`) and the static page HTML
 * (`items-html.ts`), so that both look alike.
 *
 * What the reader sees of a value is decided here, and only here:
 *
 * - An address is short, `…fe50`, so that two of them are compared at a glance. One with a note is the note.
 * - A cell that is not used is left out of a grid. In a stack it keeps its place.
 * - All rows of a state begin at one line, and have boxes of one width, so that a register stands over the array it
 *   was loaded from. Only a list of long texts among a language's variables has a width of its own. A row is halves of
 *   halves (`half`): where it does not fit it breaks in the middle, never five and three.
 * - How wide a box has to be is a class out of a list, since a page allows no `style`. It goes by the letters of the
 *   values and of the old ones.
 */
import type { State, StateCell } from "../protocol/state.ts";

/** An element of the drawing. Each has a layout in which white space between its children takes no room. */
export interface DrawnCell {
  readonly tag: "div" | "p" | "ul" | "li" | "span" | "strong" | "small" | "del";
  readonly look: string;
  /** A picture alone: what it shows is said in words elsewhere. */
  readonly isSilent?: boolean;
  /** Its words are the item's, in the item's language; those outside such an element are the page's (D266). */
  readonly isItems?: boolean;
  /** The cell of the state that it draws. If that has a `range`, `isControl` in it takes the focus. */
  readonly cell?: StateCell;
  readonly isControl?: boolean;
  readonly children: readonly (DrawnCell | string)[];
}

type Child = DrawnCell | string | false | undefined;
const el = (
  tag: DrawnCell["tag"],
  look: string,
  children: readonly Child[],
  more: Pick<DrawnCell, "isSilent" | "isItems" | "cell" | "isControl"> = {},
): DrawnCell => ({
  tag,
  look,
  ...more,
  children: children.filter((child): child is DrawnCell | string => !!child),
});
const silent = { isSilent: true };
const items = { isItems: true };

/** The name of a pointer, as it stands at what it points at. */
interface Mark {
  readonly word: string;
  readonly isNew: boolean;
  readonly index: number;
}
type Marks = ReadonlyMap<StateCell, readonly Mark[]>;

const HEX = /^0x[\da-f]+$/i;
const ADDRESS = /^0x[\da-f]{6,}$/i;

/** An address by its last four digits, any other text as it is. */
const short = (text: string): string => (ADDRESS.test(text) ? `…${text.slice(-4)}` : text);

/** What a cell is called, and what is paler: `t0` and `(x5)`. A number before the words is not the name: `0x402000 price`. */
function namesOf(cell: StateCell): { word: string; rest: string } {
  const { name = "" } = cell;
  const at = name.indexOf(" ");
  const [first, more] =
    at < 0 ? [name, splitOf(cell)?.kind ?? ""] : [name.slice(0, at), name.slice(at + 1)];
  return HEX.test(first) ? { word: more, rest: short(first) } : { word: first, rest: more };
}

const nameOf = (cell: StateCell, look = ""): Child => {
  const { word, rest } = namesOf(cell);
  return (
    !!cell.name &&
    el("span", `pg-cell-name${look}`, [word, rest && el("small", "pg-cell-pale", [rest])])
  );
};

/** A cell's value as it is read, its note, and what the value was. */
function said(cell: StateCell, isStack: boolean): { text: string; note: string; was: string } {
  const { value, to, note = "", was } = cell;
  const words = HEX.test(note) ? "" : note;
  // An address of few digits is a number like any other, unless the cell says that it points somewhere.
  const isAddress = ADDRESS.test(value) || (to !== undefined && HEX.test(value));
  // In a stack the note of a pointer says whose it is, `saved rbp`: there both are read.
  const isNote = words !== "" && isAddress && !(isStack && to);
  const text = isNote ? words : to ? short(value) : value;
  const isWhole = text === value && ADDRESS.test(value);
  return { text, note: isNote ? "" : words, was: isWhole ? (was ?? "") : short(was ?? "") };
}

const wordsOf = (text: string, isNew: boolean, to?: StateCell["to"]): DrawnCell =>
  el(isNew ? "strong" : "span", `pg-cell-value${to ? " pg-cell-points" : ""}`, [text]);
const control = { isControl: true };
const noteOf = (note: string): Child => note !== "" && el("span", "pg-cell-note", [note]);
const oldOf = (was: string): Child => was !== "" && el("del", "pg-cell-was", [was]);

const marksOf = (marks: readonly Mark[] = [], look: string): Child =>
  marks.length > 0 &&
  el(
    "span",
    `pg-cell-marks pg-cell-marks-${look}`,
    marks.map(({ word, isNew }) => el("span", isNew ? "pg-cell-mark-new" : "pg-cell-mark", [word])),
  );

/** The flags of a cell, those that are on in words for a screen reader too. */
function flagsOf({ value, was, flags = [] }: StateCell): { children: Child[]; isNew: boolean } {
  const on = new Set(value.split(" "));
  const before = was === undefined ? on : new Set((was ?? "").split(" "));
  const lit = flags.filter((flag) => on.has(flag));
  const isNew = (flag: string) => on.has(flag) !== before.has(flag);
  const looks = (flag: string) =>
    `pg-cell-flag${on.has(flag) ? " pg-cell-flag-on" : ""}${isNew(flag) ? " pg-cell-flag-new" : ""}`;
  return {
    isNew: flags.some(isNew),
    children: [
      el("span", "pg-sr", [lit.join(" ") || value]),
      el(
        "span",
        "pg-cell-flags",
        flags.map((flag) => el("span", looks(flag), [flag])),
        silent,
      ),
    ],
  };
}

// ---- A grid of boxes

/** The letters that a box of the least width has room for, and one that is twice as wide. */
const BOX = 12;
const WIDE = 28;

function boxOf(cell: StateCell, marks: Marks): DrawnCell {
  const flags = cell.flags?.length ? flagsOf(cell) : undefined;
  const isNew = flags ? flags.isNew : cell.was !== undefined;
  const { text, note, was } = said(cell, false);
  const long = flags ? BOX + 1 : Math.max(text.length + (cell.to ? 2 : 0), was.length);
  const [room, wide] =
    long > WIDE ? [WIDE, " pg-cell-line"] : long > BOX ? [WIDE, " pg-cell-wide"] : [BOX, ""];
  // Beside the name where it has room, for the values to stand still; else below them, whole.
  const isBeside = 0.9 * ((cell.name ?? "").length + was.length) + 1 <= room;
  const old = !flags && oldOf(was);
  return el(
    "li",
    `pg-cell${wide}${cell.unused ? " pg-cell-unused" : ""}`,
    [
      el(
        "span",
        `pg-cell-box${isNew ? " pg-cell-new" : ""}`,
        [
          !!(cell.name || (old && isBeside)) &&
            el("span", "pg-cell-head", [nameOf(cell), isBeside && old]),
          ...(flags?.children ?? [wordsOf(text, isNew, cell.to), noteOf(note)]),
          !isBeside && old,
        ],
        control,
      ),
      marksOf(marks.get(cell), "under"),
    ],
    { cell },
  );
}

// ---- Rows of boxes that touch

/** The least widths of a box in a row, in letters: `pg-cells-width-0` and so on. */
const WIDTHS = [4.4, 5.5, 7, 9, 12, 16, 22, 30];
/** The most boxes that a row halves; more are lines of so many. */
const LINE = 64;
/** The longest name beside a row, by its class `pg-cells-names-4` and so on. A longer one stands above it. */
const NAMES = [4, 6, 8, 10];
/** A value that is not split has at least the room of so many boxes, if it needs it. */
const TEXT = 8;

/** The next power of two. */
const upTo2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));
const CLOSES: Readonly<Record<string, string>> = { "[": "]", "(": ")", "{": "}" };
/** How a list or an object begins, with the name of its kind: `[`, `(`, `Point(`, `Point {`, `#<Point `. */
const OPENS = /^(?:#<(?:struct |data )?([\w:]*\w):?|([\w.:]*) ?[[({])/;
/** Between the name and the value of a member. */
const BINDS = /: | ?=>? ?/y;

interface Member {
  /** The key of a dictionary's entry, the name of an object's field. */
  readonly key?: string | undefined;
  readonly value: string;
  /** Both, as they are written. */
  readonly whole: string;
}

interface List {
  readonly kind: string;
  readonly members: readonly Member[];
}

/** What a list or an object holds that is written as a language has it: `[5, "a, b"]`, `Point(x=1, y=0)`. */
function listed(text: string, between = ","): List | undefined {
  const [open, object, list = ""] = OPENS.exec(text) ?? [];
  if (open === undefined) return undefined;
  const closing = [object === undefined ? CLOSES[open.at(-1) as string] : ">"];
  const members: Member[] = [];
  let from = open.length;
  let bound: { key: string; at: number } | undefined;
  let quote = "";
  const end = (at: number) => {
    const whole = text.slice(from, at).trim();
    if (whole)
      members.push({ key: bound?.key, value: text.slice(bound?.at ?? from, at).trim(), whole });
    from = at + 1;
    bound = undefined;
  };
  for (let i = open.length; i < text.length; i++) {
    const sign = text[i] as string;
    BINDS.lastIndex = i;
    if (sign === "\\") i++;
    else if (quote) quote = sign === quote ? "" : quote;
    else if (/["'`]/.test(sign)) quote = sign;
    else if (text.startsWith("#<", i)) closing.push(">");
    else if (CLOSES[sign]) closing.push(CLOSES[sign]);
    else if (sign === closing.at(-1) && !/[=-]>$/.test(text.slice(from, i + 1))) {
      closing.pop();
      if (closing.length > 0) continue;
      end(i);
      return i === text.length - 1 ? { kind: object ?? list, members } : undefined;
    } else if (closing.length > 1) continue;
    else if (sign === between) end(i);
    else if (between === "," && !bound && BINDS.test(text)) {
      bound = { key: text.slice(from, i).trim(), at: BINDS.lastIndex };
      i = BINDS.lastIndex - 1;
    }
  }
  return undefined;
}

/** The ways to read a list, of which the first is taken that finds as many values as the cell says. */
const READS: readonly ((text: string) => List | undefined)[] = [
  // In the name of its type: `deque([1, 2])`.
  (text) => {
    const { kind = "", members = [] } = listed(text) ?? {};
    const [only] = members;
    const inner =
      kind && members.length === 1 && only && !only.key ? listed(only.whole) : undefined;
    return inner && { kind, members: inner.members };
  },
  (text) => listed(text),
  // As Lisp has it: `(1 2)`.
  (text) => listed(text, " "),
];

interface Box {
  /** The number of the value, or its key. */
  readonly head: string;
  /** Without one it is taken out in this step. */
  readonly value?: string | undefined;
  /** What it was, if there was one and it can be told. */
  readonly old?: string | undefined;
}
/** What the boxes of a cell hold, if it holds as many values as it says. */
interface Split {
  /** The name of the object's kind, `Point`. */
  readonly kind: string;
  readonly boxes: readonly Box[];
  readonly hasKeys: boolean;
}

function splitOf({ value, count, first = 0, ...cell }: StateCell): Split | undefined {
  const was = cell.was ?? "";
  if (count === undefined) return undefined;
  const headOf = (i: number) => (first === null ? "" : `${first + i}`);
  if (!OPENS.test(value)) {
    const values = value.split(" ");
    const olds = was.split(" ");
    // Of values that were not split as many ways nothing says which is new.
    const isAlike = olds.length === count;
    return values.length === count
      ? {
          kind: "",
          boxes: values.map((one, i) => ({
            head: headOf(i),
            value: one,
            old: isAlike ? olds[i] : undefined,
          })),
          hasKeys: false,
        }
      : undefined;
  }
  const read = READS.find((one) => one(value)?.members.length === count);
  const { kind = "", members = [] } = read?.(value) ?? {};
  const before = read?.(was)?.members ?? [];
  // A list that was cut does not say what else it held.
  const isWhole = before.every(({ whole }) => whole !== "…");
  if (!read || members.length + (isWhole ? before.length : 0) === 0) return undefined;
  if (first !== null) {
    const olds = isWhole ? before : before.slice(0, count);
    return {
      kind,
      boxes: Array.from({ length: Math.max(count, olds.length) }, (_, i) => ({
        head: headOf(i),
        value: members[i]?.whole,
        old: olds[i]?.whole,
      })),
      hasKeys: false,
    };
  }
  const idOf = ({ key, whole }: Member) => key ?? whole;
  const olds = new Map(before.map((one) => [idOf(one), one]));
  const now = new Set(members.map(idOf));
  const boxes = [
    ...members.map((one) => ({ ...one, old: olds.get(idOf(one))?.value })),
    ...before
      .filter((one) => isWhole && !now.has(idOf(one)))
      .map(({ key, value: old }) => ({ key, value: undefined, old })),
  ];
  return {
    kind,
    boxes: boxes.map(({ key = "", value: one, old }) => ({ head: key, value: one, old })),
    hasKeys: boxes.some(({ key }) => key !== undefined),
  };
}
const longest = (texts: readonly string[]) => Math.max(...texts.map((text) => text.length));

/** How a row is drawn. */
interface Row {
  /** The classes for the width of its boxes. */
  readonly look: string;
  /** The least width of a box, in letters. */
  readonly width: number;
  /** The boxes of the longest row that has the same width. */
  readonly units: number;
}
interface Rows {
  /** The class for the width of the names, the same for all rows of a state. */
  readonly names: string;
  readonly of: (cell: StateCell) => Row;
  /** How many boxes one value of a cell takes, if its size says it. */
  readonly each: ReadonlyMap<StateCell, number>;
}
/** Up to this width, in letters, the rows of a language's variables have boxes of one width. */
const NARROW = 7;

/**
 * The cells of a grid that are rows, if it has a value that is split or sizes that differ: those, and the ones that have
 * an address, which are memory. A plain register or variable beside them is a box, as it is without them.
 */
function rowsIn(cells: readonly StateCell[]): ReadonlySet<StateCell> {
  const sizes = new Set(cells.flatMap(({ size }) => size ?? []));
  if (sizes.size < 2 && cells.every(({ count }) => count === undefined)) return new Set();
  return new Set(
    cells.filter(
      ({ count, size, name = "" }) =>
        count !== undefined || size !== undefined || HEX.test(name.split(" ", 1)[0] as string),
    ),
  );
}

/** The width of a cell's boxes in letters, and how many there are; none of a cell that is drawn whole. */
function measured(cell: StateCell, own: number): { width: number; units: number } | undefined {
  const split = splitOf(cell);
  if (!split) return cell.size === undefined ? undefined : { width: 0, units: own };
  const { boxes } = split;
  const units = upTo2(boxes.length) * own;
  if (boxes.length === 1 && cell.size !== undefined) return { width: 0, units };
  const long = longest(boxes.flatMap(({ value = "", old = "" }) => [value, old]));
  // The value, or its number or key with the old one beside it.
  const head = longest(boxes.map((one) => one.head));
  return { width: Math.max(long + 1.4, 0.82 * (head + long) + 1.9) / own, units };
}

function rowOfAll(all: readonly { width: number; units: number }[]): Row {
  const width = Math.max(0, ...all.map((one) => one.width));
  const at = WIDTHS.findIndex((one) => one >= width);
  const lane = at < 0 ? WIDTHS.length - 1 : at;
  const units = Math.min(LINE, Math.max(1, ...all.map((one) => one.units)));
  return {
    look: `pg-cells-width-${lane} pg-cells-units-${units}`,
    width: WIDTHS[lane] as number,
    units,
  };
}

function rowsOf(groups: readonly Iterable<StateCell>[]): Rows {
  const each = new Map<StateCell, number>();
  for (const group of groups) {
    const sizes = [...group].flatMap((cell) =>
      cell.size === undefined
        ? []
        : [{ cell, own: cell.size / (splitOf(cell)?.boxes.length ?? 1) }],
    );
    const least = Math.min(...sizes.map(({ own }) => own));
    for (const { cell, own } of sizes) each.set(cell, Math.min(LINE, upTo2(own / least)));
  }
  const cells = groups.flatMap((group) => [...group]);
  // A register stands over the memory that it was loaded from, so there all boxes have one width.
  const isMemory = cells.some(({ size }) => size !== undefined);
  const own = new Map<StateCell, Row>();
  const shared: { width: number; units: number }[] = [];
  let name = 0;
  for (const cell of cells) {
    const { word, rest } = namesOf(cell);
    name = Math.max(name, word.length, 0.8 * rest.length);
    const size = measured(cell, each.get(cell) ?? 1);
    if (!size) continue;
    if (isMemory || size.width <= NARROW) shared.push(size);
    else own.set(cell, rowOfAll([size]));
  }
  const all = rowOfAll(shared);
  const beside = NAMES.find((letters) => letters >= name);
  return {
    names: beside ? ` pg-cells-names pg-cells-names-${beside}` : "",
    of: (cell) => own.get(cell) ?? all,
    each,
  };
}

function rowOf(cell: StateCell, { of, each }: Rows, marks: Marks): DrawnCell {
  const { look, width, units } = of(cell);
  const split = splitOf(cell);
  const boxes: readonly Box[] = split?.boxes ?? [{ head: "", value: cell.value }];
  // What a row of values says besides stands under it.
  const isBeside = cell.count === undefined;
  const hasHeads = boxes.some(({ head }) => head !== "");
  const { text, note, was } = said(cell, false);
  const flags = cell.flags?.length ? flagsOf(cell) : undefined;
  const mine = marks.get(cell);
  const none = el("span", "pg-cells-none", [], silent);

  const lane = (i: number): DrawnCell => {
    const box = boxes[i];
    if (!box) return none;
    const isGone = box.value === undefined;
    const now = split ? (box.value ?? "") : text;
    const old = split ? (box.old ?? "") : was;
    const isNew = flags ? flags.isNew : cell.was !== undefined && (!split || box.old !== now);
    const here = mine?.filter(({ index }) => !split || index === i);
    return el("span", "pg-cells-lane", [
      el(
        "span",
        `pg-cell-box${isNew ? " pg-cell-new" : ""}${isGone ? " pg-cell-gone" : ""}${hasHeads ? "" : " pg-cells-whole"}`,
        split && hasHeads
          ? [
              el("span", "pg-cell-head", [
                split.hasKeys
                  ? el("span", "pg-cell-name", [box.head])
                  : el("small", "pg-cell-pale", [box.head], silent),
                isNew && !isGone && oldOf(old),
              ]),
              isGone ? oldOf(old) : wordsOf(now, isNew),
            ]
          : (flags?.children ?? [
              !isGone && wordsOf(now, isNew, cell.to),
              isBeside && noteOf(note),
              isNew && oldOf(old),
            ]),
      ),
      marksOf(here, "under"),
    ]);
  };
  /** So many values from this one on, over so many boxes. */
  const half = (from: number, count: number, span: number): DrawnCell =>
    count === 1
      ? lane(from)
      : el("span", `pg-cells-half pg-cells-half-${span}`, [
          half(from, count / 2, span / 2),
          half(from + count / 2, count / 2, span / 2),
        ]);

  const own = each.get(cell) ?? 1;
  const letters = text.length + (cell.to ? 2 : 0) + (note && isBeside ? note.length + 1 : 0) + 2;
  const span =
    split || cell.size !== undefined
      ? own
      : Math.min(
          Math.max(units, TEXT),
          upTo2((flags ? 4 * (cell.flags?.length ?? 0) : letters) / width),
        );
  // The values of one line, and the boxes that they take.
  const perLine = Math.min(upTo2(boxes.length), Math.max(1, LINE / span));
  const lines: DrawnCell[] = [];
  for (let from = 0; from < boxes.length; from += perLine) {
    let line = half(from, perLine, perLine * span);
    for (let taken = perLine * span; taken < units; taken *= 2)
      line = el("span", `pg-cells-half pg-cells-half-${2 * taken}`, [line, none]);
    lines.push(line);
  }
  return el(
    "li",
    `pg-cells-row ${look}${mine ? " pg-cells-row-marked" : ""}${cell.unused ? " pg-cell-unused" : ""}`,
    [
      nameOf(cell) || el("span", "pg-cell-name", []),
      el("span", "pg-cells-lanes", lines, control),
      !isBeside && noteOf(note),
    ],
    { cell },
  );
}

// ---- A stack

/** Of the room that a stack will need, so many places are kept. */
const ROOM = 16;

function placeOf(cell: StateCell, marks: Marks): DrawnCell {
  const { text, note, was } = said(cell, true);
  const isNew = cell.was !== undefined;
  return el(
    "li",
    `pg-cells-place${cell.unused ? " pg-cell-unused" : ""}`,
    [
      nameOf(cell),
      el(
        "span",
        `pg-cell-box${isNew ? " pg-cell-new" : ""}`,
        [wordsOf(text, isNew, cell.to), noteOf(note), oldOf(was)],
        control,
      ),
      marksOf(marks.get(cell), "beside"),
    ],
    { cell },
  );
}

/** The cells of each section in turn; those before the first have none. */
function sectionsOf(cells: readonly StateCell[]): { section?: string; cells: StateCell[] }[] {
  const sections: { section?: string; cells: StateCell[] }[] = [];
  for (const cell of cells) {
    if (cell.section !== undefined) sections.push({ section: cell.section, cells: [cell] });
    else if (sections.length === 0) sections.push({ cells: [cell] });
    else sections.at(-1)?.cells.push(cell);
  }
  return sections;
}

/** The boxes and the rows of a grid in their order: a list for so many of either, under the name of their section. */
function gridOf(
  cells: readonly StateCell[],
  own: ReadonlySet<StateCell>,
  rows: Rows,
  marks: Marks,
): DrawnCell[] {
  return sectionsOf(cells).flatMap(({ section, cells: all }) => {
    const lists: { isRows: boolean; cells: StateCell[] }[] = [];
    for (const cell of all) {
      const isRows = own.has(cell);
      const last = lists.at(-1);
      if (last?.isRows === isRows) last.cells.push(cell);
      else lists.push({ isRows, cells: [cell] });
    }
    const drawn = lists.map(({ isRows, cells: some }) =>
      isRows
        ? el(
            "ul",
            `pg-cells-rows${rows.names}`,
            some.map((cell) => rowOf(cell, rows, marks)),
            items,
          )
        : el(
            "ul",
            // The boxes between rows begin where those of the rows do.
            `pg-cells-grid${own.size > 0 ? rows.names : ""}`,
            some.map((cell) => boxOf(cell, marks)),
            items,
          ),
    );
    return section === undefined
      ? drawn
      : [el("p", "pg-cells-section", [section], items), ...drawn];
  });
}

function stackOf({ cells, room = 0 }: State["groups"][number], marks: Marks): DrawnCell {
  const free = Math.max(cells.length === 0 ? 1 : 0, Math.min(room, ROOM) - cells.length);
  const place = (cell: StateCell) => placeOf(cell, marks);
  // Plain values need no wide places.
  const isPlain = cells.every(({ name, note, section }) => !name && !note && section === undefined);
  const places = [
    ...Array.from({ length: free }, () =>
      el("li", "pg-cells-place pg-cells-place-free", [el("span", "pg-cell-box", [])], silent),
    ),
    ...sectionsOf(cells).flatMap(({ section, cells: own }, i) =>
      section === undefined
        ? own.map(place)
        : [
            // The first on top is the one at work.
            el("li", `pg-cells-frame${i === 0 ? " pg-cells-frame-now" : ""}`, [
              el("span", "pg-cells-frame-name", [section]),
              el("ul", "pg-cells-stack", own.map(place)),
            ]),
          ],
    ),
  ];
  return el("ul", `pg-cells-stack${isPlain ? " pg-cells-stack-plain" : ""}`, places, items);
}

// ---- The whole

/** Who points at which cell of the state. A place of a stack has an address and no name, so it marks nothing. */
function marksIn(groups: State["groups"]): Marks {
  const cells = groups.flatMap((group) => group.cells);
  const named = new Map<string, StateCell>();
  for (const cell of cells)
    if (cell.name !== undefined && !named.has(cell.name)) named.set(cell.name, cell);
  const marks = new Map<StateCell, Mark[]>();
  for (const cell of cells) {
    const target = cell.to && !cell.unused ? named.get(cell.to.name) : undefined;
    const word = namesOf(cell).word.split(" ", 1)[0];
    if (!target || !word) continue;
    const mark = { word, isNew: cell.was !== undefined, index: cell.to?.index ?? 0 };
    marks.set(target, [...(marks.get(target) ?? []), mark]);
  }
  return marks;
}

/** The drawing of a state. `unused` says how many cells it leaves out of a group, in the page's language. */
export function drawCells({ groups }: State, unused: (count: number) => string): DrawnCell {
  const marks = marksIn(groups);
  const drawn = groups.map((group) => {
    const isStack = group.layout === "stack";
    const cells = isStack
      ? group.cells
      : group.cells.filter((cell) => !cell.unused || marks.has(cell));
    return { group, isStack, cells, own: isStack ? new Set<StateCell>() : rowsIn(cells) };
  });
  const rows = rowsOf(drawn.map(({ own }) => own));
  const part = (stacks: boolean): Child => {
    const list = drawn
      .filter(({ isStack }) => isStack === stacks)
      .map(({ group, cells, own }) => {
        const hidden = group.cells.length - cells.length;
        return el("div", "pg-cells-group", [
          !!(group.title || hidden) &&
            el("p", "pg-cells-title", [
              group.title && el("span", "", [group.title], items),
              hidden > 0 && el("small", "pg-cell-pale", [unused(hidden)]),
            ]),
          ...(stacks ? [stackOf(group, marks)] : gridOf(cells, own, rows, marks)),
        ]);
      });
    return list.length > 0 && el("div", stacks ? "pg-cells-stacks" : "pg-cells-rest", list);
  };
  return el("div", "pg-cells", [part(false), part(true)]);
}
