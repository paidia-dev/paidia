// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The helpers every view is built from (docs/plan.md D118): element builders, setters, a keyed
 * list and the blocks of a long text. Internal: the npm package does not export them.
 *
 * - `h()` and `s()` make an element with `createElement` and `setAttribute`, `textContent` and
 *   listeners. Never `style`, never markup: the one HTML sink is the kernel's `toNodes`.
 * - `set()` writes an attribute and `setText()` a node's text, each only when the value differs.
 * - `keyedList()` keeps each item's node and moves only the nodes outside the longest run
 *   already in order, with `moveBefore()` where the browser has it (it keeps focus and a frame's
 *   document) and `insertBefore()` elsewhere.
 * - `blocksIn()` cuts a long text into blocks of whole lines, and `frame()` waits for the next frame.
 * - `buttonNames()` gives a button its class and its part.
 * - `showLabel()` shows one of several labels that a button holds.
 * - `pressedOnce()` keeps a key held down from pressing a button again and again.
 * - `turning()` makes a button one that its press turns into the way back (D171).
 * - `drawnIn()`, `inside()`, `groundAt()` and `isOver()` read the tree as it is drawn, through slots and
 *   shadow roots: what an element is in, the colour behind it, and whether an event is in something shown over it.
 */

import type { Hold } from "./press.ts";

export type Child = Node | string | null | undefined | false;
/** An attribute's value: `true` is the empty string, `false`, `null` and `undefined` leave it out. */
export type AttrValue = string | number | boolean | null | undefined;
/** Attributes by name; a function under `on<event>` is a listener. */
export type Attrs = Record<string, AttrValue | ((event: never) => void)>;

const SVG = "http://www.w3.org/2000/svg";

function fill(element: Element, attrs: Attrs | undefined, children: readonly Child[]): void {
  if (attrs)
    for (const [name, value] of Object.entries(attrs)) {
      if (typeof value === "function")
        element.addEventListener(name.slice(2), value as EventListener);
      else set(element, name, value);
    }
  append(element, children);
}

/** Sets or removes an attribute: `true` is "", `false`, `null` and `undefined` remove it. */
export function set(element: Element, name: string, value: AttrValue): void {
  if (value === undefined || value === null || value === false) {
    if (element.hasAttribute(name)) element.removeAttribute(name);
  } else {
    const text = value === true ? "" : String(value);
    if (element.getAttribute(name) !== text) element.setAttribute(name, text);
  }
}

/** Replaces the text of a node only when it differs. */
export function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function append(parent: Node, children: readonly Child[]): void {
  for (const child of children)
    if (child !== null && child !== undefined && child !== false)
      parent.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
}

/** An HTML element. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Attrs,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  fill(element, attrs, children);
  return element;
}

/**
 * What every button the framework draws is called by: `pg-button` and a class of its own, `button` and
 * a part of its own. A sheet then speaks of all of them, or of one.
 */
export const buttonNames = (name: string): { class: string; part: string } => ({
  class: `pg-button pg-${name}`,
  part: `button ${name}`,
});

/** An SVG element. */
export function s<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Attrs,
  ...children: Child[]
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  fill(element, attrs, children);
  return element;
}

// ---- the keyed list

/** What a list keeps for each key: the node, how to bring it to an item, and how to let go of it. */
export interface Entry<T> {
  readonly node: Node;
  update(item: T): void;
  destroy?(): void;
}

/**
 * The indices (into `old`, in the new order) that stay where they are: a longest increasing run
 * of old positions, `-1` for a node that is new. Everything else moves.
 */
export function stayingIndices(old: readonly number[]): Set<number> {
  const tails: number[] = [];
  const previous: number[] = [];
  for (let i = 0; i < old.length; i++) {
    const value = old[i] as number;
    if (value < 0) {
      previous.push(-1);
      continue;
    }
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((old[tails[mid] as number] as number) < value) lo = mid + 1;
      else hi = mid;
    }
    previous.push(lo > 0 ? (tails[lo - 1] as number) : -1);
    tails[lo] = i;
  }
  const keep = new Set<number>();
  for (
    let at = tails.length > 0 ? (tails[tails.length - 1] as number) : -1;
    at >= 0;
    at = previous[at] as number
  )
    keep.add(at);
  return keep;
}

type Movable = ParentNode & { moveBefore?(node: Node, child: Node | null): void };

/** Puts `node` before `ref` in `parent`: `moveBefore()` for a node already there, where it works. */
function place(parent: Movable, node: Node, ref: Node | null): void {
  if (node.parentNode === parent && typeof parent.moveBefore === "function") {
    try {
      parent.moveBefore(node, ref);
      return;
    } catch {
      // Not movable here (another document, a different connection state): insert.
    }
  }
  parent.insertBefore(node, ref);
}

export interface KeyedList<T> {
  /** Shows `items` in order: new keys are created, known ones updated and moved, gone ones destroyed. */
  set(items: readonly T[]): void;
  /** The node of a key now, if it is there. */
  nodeOf(key: string): Node | undefined;
  destroy(): void;
}

/**
 * A list of nodes under `parent`, before `end` (null: at the end). `create` makes the entry for
 * an item the first time its key is seen; `update` is called on every `set`.
 */
export function keyedList<T>(
  parent: Node,
  end: Node | null,
  key: (item: T, index: number) => string,
  create: (item: T) => Entry<T>,
): KeyedList<T> {
  let entries = new Map<string, Entry<T>>();
  return {
    set(items) {
      const next = new Map<string, Entry<T>>();
      const order: Entry<T>[] = [];
      const was: number[] = [];
      const positions = new Map<string, number>([...entries.keys()].map((k, i) => [k, i]));
      items.forEach((item, index) => {
        const k = key(item, index);
        const known = next.has(k) ? undefined : entries.get(k);
        const entry = known ?? create(item);
        if (!next.has(k)) next.set(k, entry);
        else return;
        entry.update(item);
        order.push(entry);
        was.push(known ? (positions.get(k) as number) : -1);
      });
      for (const [k, entry] of entries)
        if (!next.has(k)) {
          entry.destroy?.();
          entry.node.parentNode?.removeChild(entry.node);
        }
      const stay = stayingIndices(was);
      let ref: Node | null = end;
      for (let i = order.length - 1; i >= 0; i--) {
        const { node } = order[i] as Entry<T>;
        if (!stay.has(i) || node.parentNode !== parent) place(parent as Movable, node, ref);
        ref = node;
      }
      entries = next;
    },
    nodeOf: (k) => entries.get(k)?.node,
    destroy() {
      for (const entry of entries.values()) {
        entry.destroy?.();
        entry.node.parentNode?.removeChild(entry.node);
      }
      entries = new Map();
    },
  };
}

// ---- a long text

/** A block of a long text goes on in another from the next line after this many characters (docs/plan.md D181). */
const BLOCK = 16_384;

/** A text that grows in blocks of whole lines (`blocksIn`). */
export interface Blocks {
  /** The block that grows. */
  readonly last: HTMLElement;
  /** Gives `draw` the parts' texts, cut where a block ends, each with the block it goes into. */
  write<P extends { text: string }>(
    parts: readonly P[],
    draw: (into: HTMLElement, piece: string, part: P) => void,
  ): void;
  clear(): void;
}

/**
 * Cuts a text that grows in `target` into blocks of whole lines (D181): a browser lays out all of a
 * block again when it grows, so of a long text only the last one may. The first stays in `target`
 * itself, where most texts end.
 */
export function blocksIn(target: HTMLElement): Blocks {
  let last = target;
  let size = 0;
  /** `last` holds enough, and ends with a line. */
  let full = false;
  return {
    get last() {
      return last;
    },
    write(parts, draw) {
      for (const part of parts)
        for (let rest = part.text; rest; ) {
          if (full) {
            last = h("span", { class: "pg-block" });
            target.append(last);
            size = 0;
          }
          const end = size + rest.length < BLOCK ? 0 : rest.indexOf("\n", BLOCK - size - 1) + 1;
          const piece = end > 0 ? rest.slice(0, end) : rest;
          draw(last, piece, part);
          size += piece.length;
          full = size >= BLOCK && piece.endsWith("\n");
          rest = rest.slice(piece.length);
        }
    },
    clear() {
      target.replaceChildren();
      last = target;
      size = 0;
      full = false;
    },
  };
}

/** Calls `f` at the next animation frame, unless the returned function is called before. */
export const frame = (f: () => void): (() => void) => {
  if (typeof requestAnimationFrame === "function") {
    const id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(f, 16);
  return () => clearTimeout(id);
};

// ---- a button that is its own way back

/**
 * How long the button takes no press once one turned it, the usual time of a double click: the second
 * click, or a phone's second tap, was meant for what the button was before. A system may give a
 * double click longer, which the click's `detail` tells, but not of two taps.
 */
const TURNED_MS = 500;

export interface Turning {
  /** The button is the way back now. */
  readonly turned: boolean;
  /** Whether a click is meant for what the button is now. */
  takes(event: MouseEvent): boolean;
  /**
   * Makes it the way back, or not any more; `false` when it is that already, and while it is pressed:
   * the press is of what the reader read, so whoever holds the press asks again after it (D106).
   */
  turn(back: boolean): boolean;
}

/**
 * Shows one of the labels stacked in a button, or hides it and keeps its room, so that the button's box is
 * the same with each (`.pg-says`, D143).
 */
export function showLabel(label: HTMLElement, shown: boolean): void {
  set(label, "class", shown ? undefined : "pg-ghost");
  set(label, "aria-hidden", shown ? undefined : "true");
}

/** A key held down on `button` presses it once: Enter clicks at each repeat, Space as it is released. */
export function pressedOnce(button: HTMLElement): void {
  button.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  });
}

/**
 * Makes `button`, which holds the labels `first` and `back`, one whose press makes it the way back
 * (D171, D172): Reset, then Undo reset; "Use the solution", then Undo. It stays the same element, so
 * the focus stays where the reader pressed. Both labels are stacked in it, the one not shown hidden,
 * so its box is the same with either (`showLabel`). `press` keeps its presses (`holdPress`).
 */
export function turning(
  button: HTMLElement,
  first: HTMLElement,
  back: HTMLElement,
  press: Hold,
): Turning {
  let turned = false;
  /** The button was pressed and has not turned since. */
  let pressed = false;
  /** When it last did, and whether a press was the cause. */
  let at = Number.NEGATIVE_INFINITY;
  let byPress = false;
  showLabel(back, false);
  // Nor does a key held down press what the button has become.
  pressedOnce(button);
  return {
    get turned() {
      return turned;
    },
    takes(event) {
      const since = (press.began ?? event.timeStamp) - at;
      // It can turn during a press while the pointer is off it: the reader pressed what it was before.
      if (since < 0 || (byPress && (event.detail > 1 || since < TURNED_MS))) return false;
      pressed = true;
      return true;
    },
    turn(now) {
      if (now === turned || press.held) return false;
      turned = now;
      at = performance.now();
      byPress = pressed;
      pressed = false;
      showLabel(first, !turned);
      showLabel(back, turned);
      return true;
    },
  };
}

/** The parent an element is drawn in: its slot, the host of its shadow root, or its parent. */
export const drawnIn = (node: Element): Element | null => {
  if (node.assignedSlot) return node.assignedSlot;
  const parent = node.parentNode;
  return parent instanceof ShadowRoot ? parent.host : parent instanceof Element ? parent : null;
};

/** The colour behind what is drawn in `element`: the nearest around it that lets nothing through, if there is one. */
export function groundAt(element: Element): string | undefined {
  for (let at: Element | null = element; at; at = drawnIn(at)) {
    const colour = getComputedStyle(at).backgroundColor;
    if (!/^rgba|\//.test(colour)) return colour;
  }
  return undefined;
}

/**
 * Makes `node` a stop of the Tab key while it scrolls by itself, and only then. `look()` says that it has
 * other children; `stop()` ends it. `resized` is called as it or a child has another size.
 */
export function stopWhileScrolling(
  node: HTMLElement,
  resized?: () => void,
): { look(): void; stop(): void } {
  const watched = new WeakSet<Element>();
  const observer = new ResizeObserver(() => {
    const { scrollHeight, clientHeight } = node;
    const scrolls = scrollHeight > clientHeight && getComputedStyle(node).overflowY !== "visible";
    // Not from under the reader: what has the focus keeps it.
    set(node, "tabindex", scrolls || node.matches(":focus") ? 0 : undefined);
    resized?.();
  });
  observer.observe(node);
  return {
    // At its greatest height it keeps its size as its children grow.
    look() {
      for (const child of node.children)
        if (!watched.has(child)) {
          watched.add(child);
          observer.observe(child);
        }
    },
    stop: () => observer.disconnect(),
  };
}

/** Whether `node` is drawn inside `root`. */
export function inside(root: Element, node: Element): boolean {
  for (let at: Element | null = node; at; at = drawnIn(at)) if (at === root) return true;
  return false;
}

/** Whether an event is in a dialog or a popover on top of the page that does not hold `node`. */
export const isOver = (event: Event, node: Element): boolean =>
  event
    .composedPath()
    .some(
      (at) => at instanceof Element && at.matches(":modal, :popover-open") && !inside(at, node),
    );
