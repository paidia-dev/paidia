// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A formula in MathML (docs/protocol.md §5.3, docs/plan.md D194), read as text into a tree of closed
 * lists: the elements and attributes of MathML Core that lay a formula out. Nobody's parser reads what
 * a program sent: the page builds its elements from the tree one by one, and a static copy is written
 * from it with every text and value escaped (`items-html.ts`).
 *
 * An element that is not in the list, `maction` and every HTML one among them, or what is no XML
 * refuses the whole formula, and its words stand in its place: a formula with a part missing would be
 * another formula. An attribute that is not in the list, or whose value is not, is left out: tools
 * write many that say nothing here (`class`, `xmlns`), and a link, a style, an `id` or a handler is one
 * of them. `semantics` is its first child, and an `annotation` is not read. `columnalign`, which MathML Core
 * leaves to CSS, is read from a table, a row or a cell and is in the tree at each cell that it moves to a side, for the sheet.
 */

import type { Item, KindData } from "../protocol/outputs.ts";

/** An element of the tree: its attributes and children, already held to the lists. */
export interface FormulaNode {
  readonly name: string;
  readonly attributes: readonly (readonly [name: string, value: string])[];
  readonly children: readonly (FormulaNode | string)[];
}

/**
 * How deep elements nest at most: 16 fractions, each in the next, with the rows around them. One engine
 * lays out what stretches (a bracket, a root) once for every level it is in.
 */
export const MAX_FORMULA_DEPTH = 48;

/** The most characters of MathML in the formulas that a page draws of one output, all together. */
export const MAX_OUTPUT_FORMULAS_LENGTH = 128 * 1024;

/** The elements that hold text, and nothing else. */
const TOKENS = new Set(["mi", "mn", "mo", "ms", "mtext"]);

const LENGTH = /^[+-]?(?:\d{1,3}(?:\.\d{1,4})?|\.\d{1,4})(?:em|ex|px|pt|pc|cm|mm|in|%)$|^0$/;
const FLAG = /^(?:true|false)$/;
const SPAN = /^[1-9]\d?$/;
/** A side for each column, from the first on; the last one holds for the columns after it. */
const SIDES = /^(?:left|center|right)(?:\s+(?:left|center|right))*$/;

/** What every element takes. No colours and no sizes of text: the page's hold (D185). */
const GLOBAL = { dir: /^(?:ltr|rtl)$/, displaystyle: FLAG, scriptlevel: /^[+-]?\d$/ };

/** The elements, and what each takes beside `GLOBAL`. */
const ELEMENTS: Readonly<Record<string, Readonly<Record<string, RegExp>>>> = {
  math: {},
  mrow: {},
  mi: { mathvariant: /^normal$/ },
  mn: {},
  mo: {
    form: /^(?:prefix|infix|postfix)$/,
    lspace: LENGTH,
    rspace: LENGTH,
    minsize: LENGTH,
    maxsize: LENGTH,
    stretchy: FLAG,
    symmetric: FLAG,
    largeop: FLAG,
    movablelimits: FLAG,
  },
  mtext: {},
  ms: {},
  mspace: { width: LENGTH, height: LENGTH, depth: LENGTH },
  mfrac: { linethickness: LENGTH },
  msqrt: {},
  mroot: {},
  mstyle: {},
  merror: {},
  mpadded: { width: LENGTH, height: LENGTH, depth: LENGTH, lspace: LENGTH, voffset: LENGTH },
  mphantom: {},
  msub: {},
  msup: {},
  msubsup: {},
  munder: { accentunder: FLAG },
  mover: { accent: FLAG },
  munderover: { accent: FLAG, accentunder: FLAG },
  mmultiscripts: {},
  mprescripts: {},
  mtable: { columnalign: SIDES },
  mtr: { columnalign: SIDES },
  mtd: { columnspan: SPAN, rowspan: SPAN, columnalign: /^(?:left|center|right)$/ },
};

/** XML's five, and the invisible operators, which programs write by name. */
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ApplyFunction: "\u2061",
  af: "\u2061",
  InvisibleTimes: "\u2062",
  it: "\u2062",
  InvisibleComma: "\u2063",
  ic: "\u2063",
};

class Refused extends Error {}

/** `text` with its references read; `undefined` characters and names that are not in the table refuse. */
const plain = (text: string): string =>
  text.replace(/&([^;&]{0,32}(;?))/g, (whole, body: string, end: string) => {
    const name = body.slice(0, -1);
    const code = /^#(?:(\d{1,7})|x([\da-fA-F]{1,6}))$/.exec(name);
    const point = code ? Number.parseInt(code[1] ?? code[2] ?? "", code[1] ? 10 : 16) : 0;
    if (end && point > 0x1f && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff))
      return String.fromCodePoint(point);
    const named = end && Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : undefined;
    if (named === undefined) throw new Refused(`${whole.slice(0, 24)} is not a character`);
    return named;
  });

/** A comment or the XML declaration; an end tag; a start tag, its attributes and its end. */
const SKIPPED = /<!--.*?-->|<\?xml [^?]*\?>/sy;
const END = /<\/(?:[\w.-]+:)?([\w.-]+)\s*>/y;
const START = /<(?:[\w.-]+:)?([\w.-]+)/y;
const ATTRIBUTE = /\s+([\w.:-]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
const CLOSE = /\s*(\/?)>/y;

interface Open {
  readonly name: string;
  readonly attributes: (readonly [string, string])[];
  readonly children: (FormulaNode | string)[];
  /** In an `annotation`: read past, whatever it is. */
  readonly skipped: boolean;
  /** Its `columnalign`, and in a row the column that the next cell begins. */
  readonly sides?: readonly string[] | undefined;
  column: number;
}

/** The tree of `text`, whose root is `math`; a string says why there is none. */
export function parseFormula(text: string): FormulaNode | string {
  try {
    return read(text);
  } catch (error) {
    if (error instanceof Refused) return error.message;
    throw error;
  }
}

const trees = new WeakMap<object, FormulaNode | string>();
const plans = new WeakMap<readonly Item[], ReadonlyMap<Item, FormulaNode | string>>();

/**
 * The formulas among an output's items: the tree of each that a page draws, or why it shows the words,
 * in the items' order. One that is left out counts for nothing, so a shorter one after it may fit.
 */
export function planFormulas(items: readonly Item[]): ReadonlyMap<Item, FormulaNode | string> {
  const known = plans.get(items);
  if (known) return known;
  const plan = new Map<Item, FormulaNode | string>();
  let total = 0;
  for (const item of items) {
    if (item.op === "clear" || item.kind !== "application/mathml+xml") continue;
    const data = item.data as KindData<typeof item.kind>;
    const long = total + data.mathml.length > MAX_OUTPUT_FORMULAS_LENGTH;
    const tree = long ? "too many in one output" : (trees.get(data) ?? parseFormula(data.mathml));
    if (!long) trees.set(data, tree);
    if (typeof tree !== "string") total += data.mathml.length;
    plan.set(item, tree);
  }
  plans.set(items, plan);
  return plan;
}

function read(text: string): FormulaNode {
  let at = 0;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (found) at = pattern.lastIndex;
    return found;
  };
  const stack: Open[] = [];
  let root: FormulaNode | undefined;

  const close = (open: Open) => {
    if (open.skipped) return;
    // What `semantics` stands for is its first child.
    const node = open.name === "semantics" ? open.children[0] : open;
    if (node === undefined || typeof node === "string") throw new Refused("<semantics> is empty");
    const { name, attributes, children } = node;
    const parent = stack.at(-1);
    if (parent) parent.children.push({ name, attributes, children });
    else root = { name, attributes, children };
  };

  while (at < text.length) {
    const parent = stack.at(-1);
    if (text[at] !== "<") {
      const next = text.indexOf("<", at);
      const run = text.slice(at, next < 0 ? text.length : next);
      at += run.length;
      if (parent?.skipped) continue;
      if (parent && TOKENS.has(parent.name)) parent.children.push(plain(run));
      else if (run.trim()) throw new Refused(`text outside of ${[...TOKENS].join(", ")}`);
      continue;
    }
    if (take(SKIPPED)) continue;
    const ended = take(END);
    if (ended) {
      const open = stack.pop();
      if (!open || open.name !== ended[1]) throw new Refused(`</${ended[1]}> ends no element`);
      close(open);
      continue;
    }
    const started = take(START);
    if (!started) throw new Refused("no XML");
    const name = started[1] as string;
    if (root) throw new Refused("more than one element");
    const skipped = !!parent?.skipped || name === "annotation" || name === "annotation-xml";
    const element = Object.hasOwn(ELEMENTS, name) ? ELEMENTS[name] : undefined;
    if (!skipped) {
      if (!element && name !== "semantics")
        throw new Refused(`<${name.slice(0, 32)}> is not taken`);
      if ((name === "math") !== !parent) throw new Refused("<math> is the one outermost element");
      if (parent && TOKENS.has(parent.name)) throw new Refused(`<${name}> in <${parent.name}>`);
      if (stack.length >= MAX_FORMULA_DEPTH) throw new Refused("nested too deep");
    }
    const attributes: [string, string][] = [];
    let sides: string[] | undefined;
    for (let found = take(ATTRIBUTE); found; found = take(ATTRIBUTE)) {
      const [key, value] = [found[1] as string, (found[2] ?? found[3] ?? "").trim()];
      const takes = Object.hasOwn(GLOBAL, key)
        ? GLOBAL[key as keyof typeof GLOBAL]
        : element && Object.hasOwn(element, key)
          ? element[key]
          : undefined;
      if (skipped || !takes?.test(value)) continue;
      if (key === "columnalign") sides ??= value.split(/\s+/);
      else if (!attributes.some(([other]) => other === key)) attributes.push([key, value]);
    }
    if (name === "mtd" && parent) {
      // The cell's own, else its row's, else its table's. A cell from a row above that reaches into this one is not counted.
      const given = sides ?? parent.sides ?? stack.at(-2)?.sides;
      const side = given?.[Math.min(parent.column, given.length - 1)];
      if (side && side !== "center") attributes.push(["columnalign", side]);
      parent.column += Number(attributes.find(([key]) => key === "columnspan")?.[1] ?? 1);
    }
    const end = take(CLOSE);
    if (!end) throw new Refused(`<${name.slice(0, 32)}> is no XML`);
    const open: Open = { name, attributes, children: [], skipped, sides, column: 0 };
    if (end[1]) close(open);
    else stack.push(open);
  }
  if (stack.length > 0) throw new Refused(`<${stack.at(-1)?.name}> has no end`);
  if (!root) throw new Refused("no <math>");
  return root;
}
