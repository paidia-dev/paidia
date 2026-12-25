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
 * needs none of this: it says so and keeps the focus (`controls.ts`).
 *
 * A control that the focus came to in this way is not pressed by Enter or Space until the reader has shown that they
 * are there (`lend()`): when a line for the program's input goes is up to the program, and who types into it would
 * press Run with the next space, and admit the text it runs. The same holds for the Send of the question before a
 * remote once a character is typed on it (`typedOn()`).
 */
import type { PlaygroundModel } from "../core/facade.ts";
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
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at === null || at === document.body || at === document.documentElement ? undefined : at;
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

/** The control whose focus a drawing gave it, until the reader shows that they are there. */
let lent: Element | undefined;

/** Enter and Space on what has a lent focus are nobody's press: no click follows, and nothing hears them. */
function swallow(event: KeyboardEvent): void {
  if (event.currentTarget !== lent || (event.key !== "Enter" && event.key !== " ")) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

/** The reader is there: they pressed it, or left it, so that a key of theirs brings the focus back. */
function own(event: Event): void {
  if (event.currentTarget !== lent) return;
  // The window lost the focus, not the control.
  if (event.type === "blur" && focused() === lent) return;
  lent = undefined;
}

/** What Enter and Space press: every `<input>` that takes no text and opens nothing to choose from is a button too. */
const PRESSED = ["button", "submit", "reset", "image", "checkbox", "radio"];
const TYPED = `input${PRESSED.map((type) => `:not([type=${type}])`).join("")}, textarea, select`;

/** `element` has the focus from a drawing. What is typed into takes the keys: they change a text and press nothing. */
function lend(element: Element): void {
  lent = undefined;
  if (!(element instanceof HTMLElement)) return;
  if (element.isContentEditable || element.matches(TYPED)) return;
  lent = element;
  for (const type of ["keydown", "keyup"] as const)
    element.addEventListener(type, swallow, { capture: true });
  for (const type of ["pointerdown", "blur"]) element.addEventListener(type, own);
}

/**
 * A key that went down on `button`, which has the focus because something came: a character there is the
 * reader writing on, who has not seen it. The next Enter or Space is then no press of it either.
 */
export function typedOn(button: Element, event: KeyboardEvent): void {
  const { key, ctrlKey, metaKey, altKey } = event;
  if ([...key].length === 1 && key !== " " && !ctrlKey && !metaKey && !altKey) lend(button);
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
  const wasLent = held === lent;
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
  if (taker === held && !wasLent) lent = undefined;
  else if (taker) lend(taker);
}
