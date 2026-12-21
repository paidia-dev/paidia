// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A playground that fills the window (docs/plan.md D173), loaded at the first press of the
 * `expand` control. The view's root (`.pg`) becomes a popover the page shows by hand
 * (`popover="manual"`): the browser draws it in its top layer, over everything the page stacks
 * and outside every ancestor that clips or transforms it, without moving a node. So a renderer's
 * frame does not reload, a run goes on, and the editor keeps its focus and its selection.
 *
 * Only the inside of the shadow root is shown there. The element stays where it was, its place
 * held at the size it had, so nothing in the page moves (D106) and no attribute of the element
 * changes. A manual popover leaves the page behind it alive, so this makes it `inert`, as a modal
 * dialog would: everything beside the root's ancestors. Leaving undoes exactly that, scrolls back
 * what had scrolled, and returns the focus it took from outside. It leaves by itself as soon as
 * the browser does not draw it any more, whatever the reason: the page behind is never left inert
 * with nothing over it.
 */
import { sheetOf } from "../core/styles.ts";
import { drawnIn, inside, isOver } from "./dom.ts";
import css from "./full-window.css?raw";

let sheet: CSSStyleSheet | undefined;

/**
 * The window's box, set on the root as important: a width, a margin or a `position` that a page's
 * `::part(root)` gives the playground in its text is not the window's.
 */
const BOX = {
  position: "fixed",
  inset: "0",
  float: "none",
  "box-sizing": "border-box",
  "inline-size": "auto",
  "block-size": "auto",
  "min-inline-size": "0",
  "max-inline-size": "none",
  "min-block-size": "0",
  "max-block-size": "none",
  margin: "0",
  // Inherited: an ancestor that the page makes invisible would make the window so.
  visibility: "visible",
};

/** What the place takes from the root, as computed: its size whatever the page's box model is. */
const PLACE = [
  "box-sizing",
  "width",
  "height",
  "margin",
  "padding",
  "border-width",
  "border-style",
] as const;

/** The part of the browser's `CloseWatcher` used here, which TypeScript's DOM types do not have. */
interface CloseWatcher extends EventTarget {
  destroy(): void;
}

export interface FillOptions {
  /** The editor's host: the first Escape in it is the editor's. */
  readonly editor: Element;
  /** Whether every Escape in the editor is the editor's: Vim's keys. */
  escapes(): boolean;
  /**
   * Told the way to leave once the root fills the window, and `undefined` once it has left,
   * whoever asked: the button, Escape or the view.
   */
  turned(leave: (() => void) | undefined): void;
  /** The button that leaves: it takes the focus of a reader who pressed a control elsewhere. */
  button(): HTMLElement | undefined;
}

/** What is drawn beside an element: what its slot shows, or its parent's other children. */
const beside = (node: Element): Element[] =>
  [...(node.assignedSlot?.assignedElements() ?? node.parentNode?.children ?? [])].filter(
    (other) => other !== node,
  );

/** The element with the focus, inside the shadow roots it is in. */
function focused(): Element | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

/**
 * The colour behind the root: the first opaque one of its ancestors, which the default look lets
 * through. None: the browser's own canvas, which the sheet falls back to.
 */
function groundOf(root: Element): string | undefined {
  for (let at = drawnIn(root); at; at = drawnIn(at)) {
    const colour = getComputedStyle(at).backgroundColor;
    if (!/^rgba|\//.test(colour)) return colour;
  }
  return undefined;
}

/** Whether the browser draws the root: no ancestor hides it, or skips what it holds (a closed `<details>`). */
const isDrawn = (root: Element): boolean =>
  root.checkVisibility?.() ?? root.getClientRects().length > 0;

/** The playground that fills the window now: one at a time. */
let current: (() => void) | undefined;

/** Fills the window with `root`, the view's; nothing while the browser does not draw it. */
export function fillWindow(root: HTMLElement, options: FillOptions): void {
  if (!isDrawn(root)) return;
  current?.();
  const undo: (() => void)[] = [];
  const over = new AbortController();
  const { signal } = over;
  const scope = root.getRootNode() as ShadowRoot;
  sheet ??= sheetOf(css);
  if (!scope.adoptedStyleSheets.includes(sheet)) scope.adoptedStyleSheets.push(sheet);

  // Its place: the box that holds it takes its box model, through the CSSOM. The computed sizes,
  // not the drawn ones: a transform or a zoom around the playground holds for its place too.
  const place = (root.parentElement as HTMLElement).style;
  const style = getComputedStyle(root);
  const was = PLACE.map((name) => [name, style.getPropertyValue(name)] as const);
  for (const [name, value] of was) place.setProperty(name, value);
  place.borderColor = "transparent";
  // As wide as it was in a page that sizes the element by its content, never wider than its place.
  place.maxInlineSize = "100%";
  undo.push(() => {
    for (const name of [...PLACE, "border-color", "max-inline-size"]) place.removeProperty(name);
  });

  const ground = groundOf(root);
  if (ground) root.style.setProperty("--_ground", ground);
  undo.push(() => root.style.removeProperty("--_ground"));

  // The page behind: what has scrolled is put back, and what is beside the root is not reached
  // meanwhile. A closed dialog or popover is not behind: the page may open it over the window.
  const from = focused();
  for (let at: Element | null = root; at; at = drawnIn(at)) {
    const box = at;
    const { scrollLeft: left, scrollTop: top } = box;
    if (box !== root) undo.push(() => box.scrollTo({ left, top, behavior: "instant" }));
    // Beside the body is the head, which is not drawn.
    if (box === document.body) continue;
    for (const other of beside(box))
      if (
        other instanceof HTMLElement &&
        !other.inert &&
        !other.matches("dialog:not([open]), [popover]:not(:popover-open)")
      ) {
        other.inert = true;
        undo.push(() => {
          other.inert = false;
        });
      }
  }

  for (const [name, value] of Object.entries(BOX)) root.style.setProperty(name, value, "important");
  undo.push(() => {
    for (const name of Object.keys(BOX)) root.style.removeProperty(name);
  });
  root.popover = "manual";
  root.showPopover();
  // By script, over in a moment: a CSS animation on the root keeps WebKit from laying it out again
  // when the window's width crosses the sheet's media query.
  if (matchMedia("(prefers-reduced-motion: no-preference)").matches)
    root.animate({ opacity: [0, 1] }, { duration: 120, easing: "ease-out" });
  current = leave;
  options.turned(leave);
  if (!from || !inside(root, from)) {
    options.button()?.focus({ preventScroll: true });
    // Back where it was, unless the reader has gone on to the editor.
    undo.push(() => {
      if (from instanceof HTMLElement && focused() === options.button())
        from.focus({ preventScroll: true });
    });
  }

  // Whatever stops the browser from drawing it (a dialog that closes around it, a media query that
  // hides an ancestor) gives the page back. The observer tells when a box comes or goes, in this
  // document's own window: a frame the page is in may scroll out of view.
  const seen = new IntersectionObserver(
    () => {
      if (!isDrawn(root)) leave();
    },
    { root: document },
  );
  seen.observe(root);

  // A close request leaves, a phone's Back among them, in a browser that lets a page hear it.
  const Watcher = (globalThis as { CloseWatcher?: new () => CloseWatcher }).CloseWatcher;
  const watcher = Watcher && new Watcher();
  watcher?.addEventListener("close", leave, { signal });

  // The focus stays inside. What is around the root cannot be inert, nor can a drawing beside it
  // or what the page adds behind: focus that lands there comes to the button that leaves. A script
  // of the page that keeps the focus elsewhere answers inside that call, and has the last word.
  let returning = false;
  const onFocus = (event: FocusEvent): void => {
    if (returning || event.composedPath().includes(root) || isOver(event, root)) return;
    returning = true;
    options.button()?.focus({ preventScroll: true });
    returning = false;
  };
  document.addEventListener("focusin", onFocus, { signal });

  // Escape leaves, unless something in the playground takes it. In the editor it closes a list or
  // a panel, and the Tab after it leaves the editor (WCAG 2.1.2): the first one is the editor's,
  // and a second in a row, nothing between them, leaves the window. With Vim's keys the editor
  // keeps them all. On the window: after every listener of the playground has had the key. The
  // pointer counts where it goes, too: a tag's detail opens under it.
  let taken = false;
  const forget = (): void => {
    taken = false;
  };
  for (const type of ["pointerdown", "pointerover", "focusin"] as const)
    root.addEventListener(type, forget, { capture: true, signal });
  const onKey = (event: KeyboardEvent): void => {
    const last = taken;
    forget();
    if (event.key !== "Escape" || event.isComposing || isOver(event, root)) return;
    // Not also the page's: a dialog that holds the playground stays open.
    const cancelled = event.defaultPrevented;
    event.preventDefault();
    const editors = event.composedPath().includes(options.editor);
    // A key held down is one press.
    if (event.repeat) taken = last;
    else if (editors ? last && !options.escapes() : !cancelled) leave();
    else taken = editors;
  };
  addEventListener("keydown", onKey, { signal });

  function leave(): void {
    if (signal.aborted) return;
    over.abort();
    seen.disconnect();
    watcher?.destroy();
    current = undefined;
    // Already closed if the element left the page: then only the attribute goes.
    if (root.matches(":popover-open")) root.hidePopover();
    root.removeAttribute("popover");
    // The focus last: what had it is no longer inert.
    for (const step of undo) step();
    options.turned(undefined);
  }
}
