/**
 * What the reader looks at stays where it is while a tab changes the page's height (docs/plan.md D106,
 * D196).
 */
import { drawnIn } from "../view/dom.ts";

const HELD = "--_held";

/** Lets `below` be as high as what it holds. */
export const letGo = (below: HTMLElement): void => {
  below.style.removeProperty(HELD);
};

/** The box that scrolls `node`: the nearest that has something to scroll, else the page. */
function scrollerOf(node: Element): Element {
  const { body, documentElement: html } = document;
  for (let at = drawnIn(node); at && at !== html; at = drawnIn(at)) {
    // The body's own overflow is the window's, unless <html> has one.
    if (at === body && getComputedStyle(html).overflowY === "visible") break;
    if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY))
      return at;
  }
  return document.scrollingElement ?? html;
}

/**
 * Does `change` and puts `node` back where it was in the window. At the end of the page, where
 * something shorter leaves too little to scroll by, `below`, the box under `node`, is held as high as
 * that takes (`--_held`, which its sheet reads) until `letGo`.
 */
export function keepingPlace(node: Element, below: HTMLElement, change: () => void): void {
  const scroller = scrollerOf(node);
  const top = () => node.getBoundingClientRect().top;
  const was = top();
  change();
  const wanted = scroller.scrollTop + top() - was;
  const lacking = wanted - (scroller.scrollHeight - scroller.clientHeight);
  if (lacking > 0)
    below.style.setProperty(HELD, `${below.getBoundingClientRect().height + lacking}px`);
  // At once, also on a page that scrolls smoothly.
  scroller.scrollTo({ top: wanted, behavior: "instant" });
}
