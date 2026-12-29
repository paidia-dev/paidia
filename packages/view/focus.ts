// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Where the focus goes when a view hides, removes or disables what has it (docs/plan.md D185): a browser
 * drops it then, and the next Tab begins at the top of the page. One rule, for every part that a playground
 * draws and for each `<paidia-control>`: `keepFocus()` around the drawing. After it the focus is, without
 * scrolling, on the first of these that takes it:
 *
 * 1. what had it, if it can hold it still (it was moved, or taken out and put back);
 * 2. what that or something around it leaves it to (`leaveFocus()`): Edit to the editor, a question to
 *    what had the focus before it;
 * 3. Run, the editor, Reset, of the same playground: first in the same view, then elsewhere on the page.
 *
 * If the reader has gone on meanwhile the focus stays where they are. A button that cannot be pressed for a while
 * needs none of this: it says so and keeps the focus (`controls.ts`). An item's action leaves it to another (`item-actions.ts`).
 *
 * Enter and Space press nothing on a control that the focus came to in this way, or on the Send of a question
 * (`askFocus()`), while the reader may still be at something else (`lend()`): in the first half second, in the half
 * second after one that came too early, and while they write a line: until its Enter, or for Space until a second after
 * its last character, but on Send. On what takes the place of the button that they have just pressed (`passFocus()`)
 * a key that came too early starts no other half second: who presses on steadily is at nothing else. When the line for a program's
 * input goes is up to the program: who types into it would press Run with the next space. Where that would run a
 * foreign text that the reader's last press of Run was not on, waiting is not enough: they leave the control and come back.
 */
import type { PlaygroundModel } from "../core/facade.ts";
import { isKnown } from "../core/runs.ts";
import { drawnIn, inside } from "./dom.ts";

/** Gives the focus to something; whether that took it. */
type Heir = () => boolean;

const heirs = new WeakMap<Element, Heir>();

/** What draws a control from the state as it is now, ready for the focus. */
const updates = new WeakMap<Element, () => void>();

/** The buttons of each playground that take the focus last, wherever the page has them. */
const buttons = new WeakMap<PlaygroundModel, { run: Set<Taker>; reset: Set<Taker> }>();

/**
 * A button, and what draws it from the state as it is now, ready for the focus: it may stand in a view that is
 * drawn later.
 */
interface Taker {
  readonly button: HTMLElement;
  readonly update: () => void;
}

/** The element that has the focus, inside the shadow roots it is in; none if it is the page's body. */
export function focused(): Element | undefined {
  // By the getter: an `<iframe name="activeElement">` of the page's content takes the place of the property.
  let at = Reflect.get(Document.prototype, "activeElement", document) as Element | null;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at === null || at === document.body || at === document.documentElement ? undefined : at;
}

/** What shows a playground: its element, its controls and its outputs' panes. */
const PARTS = "paidia-playground, paidia-control, paidia-output";

/**
 * Whether `at` is in what shows the playground that `el` is drawn in: in the same element (the view's root, `.pg`, in a
 * page's own DOM), or in another one of that playground.
 */
export function shownWith(el: Element, at: Element): boolean {
  const root = el.getRootNode();
  const here = root instanceof ShadowRoot ? root.host : el.closest(".pg");
  if (!here) return false;
  if (inside(here, at)) return true;
  const idOf = (part: Element) =>
    part.localName === "paidia-playground" ? part.id : part.getAttribute("for");
  const id = here.matches(PARTS) ? idOf(here) : undefined;
  for (let up: Element | null = at; id && up; up = drawnIn(up))
    if (up.matches(PARTS)) return idOf(up) === id;
  return false;
}

const holds = (element: Element): boolean =>
  element.isConnected && !element.matches(":disabled") && element.checkVisibility();

/** Gives `element` the focus, in its place in the window; whether it has it. */
export function giveFocus(element: Element | undefined | null): boolean {
  if (!(element instanceof HTMLElement) || !holds(element)) return false;
  element.focus({ preventScroll: true });
  return focused() === element;
}

/** Says who gets the focus when `element`, or something in it, loses it to a drawing. */
export function leaveFocus(element: Element, heir: Heir): void {
  heirs.set(element, heir);
}

/** What the focus left last, inside the shadow roots it is in. */
let left: Element | undefined;
const onLeave = (event: Event): void => {
  const [at] = event.composedPath();
  if (at instanceof Element) left = at;
};

/** `element`, which a press or its own coming gives the focus, leaves it to what had it before. */
export function returnFocus(element: HTMLElement): void {
  let before: Element | undefined;
  // Added once, however many there are.
  document.addEventListener("focusout", onLeave, { capture: true });
  element.addEventListener("focusin", ({ relatedTarget }) => {
    if (!(relatedTarget instanceof Element) || element.contains(relatedTarget)) return;
    // Of a button in another shadow root the event names the root's host alone, such as a `<paidia-control>`.
    before = left && inside(relatedTarget, left) ? left : relatedTarget;
  });
  leaveFocus(element, () => {
    if (before) updates.get(before)?.();
    return giveFocus(before);
  });
}

/** So long nobody has read what came: as long as Chromium takes no answer at its own questions. */
const UNREAD_MS = 500;

/** So long after a character no space comes that ends its word: who stops to think does so after the space. */
const WORD_MS = 1000;

/** A control that something which came or went gave the focus, until the reader presses it by a pointer or leaves it. */
interface Lent {
  readonly on: HTMLElement;
  /** Its playground, whose code it may run. */
  readonly pg: PlaygroundModel;
  /** It is the Send of a question: who writes there has not read it, so a pause does not end their line. */
  readonly asks: boolean;
  /** It stands where the reader has just pressed: a key that comes too early does not start the half second again. */
  readonly follows: boolean;
  /** Before this time (`performance.now()`) Enter and Space were meant for something else. */
  unread: number;
  /** The reader is writing a line, which goes nowhere: when its last character came. Its Enter ends it, and presses nothing. */
  wrote: number | undefined;
  /** The key that presses the control, while it is down. */
  pressed?: string | undefined;
}

let lent: Lent | undefined;

/** What Enter and Space press: every `<input>` that takes no text and opens nothing to choose from is a button too. */
const PRESSED = ["button", "submit", "reset", "image", "checkbox", "radio"];
const TYPED = `input${PRESSED.map((type) => `:not([type=${type}])`).join("")}, textarea, select`;

/** Whether what has the focus holds a text that the reader may still be writing. */
const holdsText = (element: Element): boolean =>
  element instanceof HTMLElement &&
  (element.isContentEditable || (element.matches(TYPED) && "value" in element && !!element.value));

/** Enter and Space on what has a lent focus are nobody's press at first: no click follows, and nothing hears them. */
function onKey(event: KeyboardEvent): void {
  if (!lent || event.currentTarget !== lent.on) return;
  const { type, key, repeat, timeStamp } = event;
  if (key !== "Enter" && key !== " ") {
    const character = [...key].length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (character && type === "keydown") lent.wrote = timeStamp;
    return;
  }
  const its = key === lent.pressed;
  lent.pressed = undefined;
  if (type === "keydown") {
    const { wrote, unread, asks, pg } = lent;
    const writes = wrote !== undefined && (key === "Enter" || asks || timeStamp < wrote + WORD_MS);
    // A press never admits a foreign text here: the reader has not seen it.
    if (repeat ? its : !writes && timeStamp >= unread && isKnown(pg)) {
      lent.pressed = key;
      return;
    }
    if (repeat || !lent.follows) lent.unread = timeStamp + UNREAD_MS;
    if (key === "Enter") lent.wrote = undefined;
    else if (writes) lent.wrote = timeStamp;
  } else if (its) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

/** The reader is there: they pressed it, or left it, so that a key of theirs brings the focus back. */
function own(event: Event): void {
  if (!lent || event.currentTarget !== lent.on) return;
  // The window lost the focus, not the control.
  if (event.type === "blur" && focused() === lent.on) return;
  lent = undefined;
}

/**
 * `element` has the focus from something that came or went. What is typed into takes the keys: they change a text and
 * press nothing.
 */
function lend(
  element: Element,
  pg: PlaygroundModel,
  {
    asks = false,
    follows = false,
    writes = false,
  }: { asks?: boolean; follows?: boolean; writes?: boolean },
): void {
  lent = undefined;
  if (!(element instanceof HTMLElement)) return;
  if (element.isContentEditable || element.matches(TYPED)) return;
  const now = performance.now();
  const unread = now + UNREAD_MS;
  lent = { on: element, pg, asks, follows, unread, wrote: writes ? now : undefined };
  for (const type of ["keydown", "keyup"] as const)
    element.addEventListener(type, onKey, { capture: true });
  for (const type of ["pointerdown", "blur"]) element.addEventListener(type, own);
}

/** Gives the focus to `button`, which answers a question of `pg` that may come while the reader is at something else. */
export function askFocus(button: HTMLElement, pg: PlaygroundModel): void {
  button.focus();
  lend(button, pg, { asks: true });
}

/** Gives the focus to `button`, which came in the place of another that had it; `follows`: of one just pressed. */
export function passFocus(
  button: HTMLElement | undefined,
  pg: PlaygroundModel,
  follows: boolean,
): void {
  if (button && giveFocus(button)) lend(button, pg, { follows });
}

/**
 * The editor of `pg` takes the focus, where there is one to type in: once it is there, unless the reader has
 * gone on by then.
 */
function focusEditor(pg: PlaygroundModel): boolean {
  if (pg.snapshot.editorRung === "none") return false;
  if (pg.state.editorReady) {
    pg.focus();
    return true;
  }
  const off = pg.subscribe(() => {
    if (!pg.state.editorReady) return;
    off();
    if (!focused()) pg.focus();
  });
  return true;
}

/**
 * `button` is the control `name` of `pg`, drawn by the framework or the site's own: Edit leaves the focus to the
 * editor, and a Run or a Reset takes it, until the returned function is called. `update` makes it
 * ready to be given the focus.
 */
export function joinFocus(
  pg: PlaygroundModel,
  name: string,
  button: HTMLElement,
  update: () => void,
): () => void {
  updates.set(button, update);
  if (name === "edit") leaveFocus(button, () => focusEditor(pg));
  if (name !== "run" && name !== "reset") return () => {};
  const its = buttons.get(pg) ?? { run: new Set(), reset: new Set() };
  buttons.set(pg, its);
  const taker = { button, update };
  its[name].add(taker);
  return () => its[name].delete(taker);
}

function focusHome(root: Element, pg: PlaygroundModel): boolean {
  const { run = [], reset = [] } = buttons.get(pg) ?? {};
  const first = (of: Iterable<Taker>): boolean =>
    [true, false].some((here) =>
      [...of].some(({ button, update }) => {
        if (inside(root, button) !== here) return false;
        if (!here) update();
        return giveFocus(button);
      }),
    );
  return first(run) || focusEditor(pg) || first(reset);
}

/** Draws with `draw` something of `pg` in `root`; what it takes the focus from gives it on. */
export function keepFocus(root: Element, pg: PlaygroundModel, draw: () => void): void {
  const held = focused();
  if (!held || !inside(root, held)) {
    draw();
    return;
  }
  const before = held === lent?.on ? lent : undefined;
  const writes = holdsText(held);
  const next: Heir[] = [() => giveFocus(held)];
  for (let at: Element | null = held; at && at !== root; at = drawnIn(at)) {
    const heir = heirs.get(at);
    if (heir) next.push(heir);
  }
  draw();
  const now = focused();
  if (now === held ? holds(held) : now !== undefined) return;
  if (!next.some((heir) => heir())) focusHome(root, pg);
  const taker = focused();
  // What only moved, or was put back, has its focus from whom it had it.
  if (taker === held) lent = before;
  else if (taker) lend(taker, pg, { writes });
}
