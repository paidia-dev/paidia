/**
 * The height of a drawn page that is as high as its window (docs/plan.md D149). The page makes the
 * renderer frame as high as its document says it is, so a document of `100vh` and a margin would
 * grow with each answer. This text runs in the frame, after a renderer's module
 * (`kernel/render-host.ts`): a document whose height changes with the window's, twice in a row, gets
 * a height of its own, and scrolls.
 */

/** The height of a document that would follow its window, in CSS pixels. */
export const OWN_HEIGHT = 400;

/**
 * An expression: installs the watch, and gives a function that lets the document follow its content
 * again. Browsers differ in what they tell first, the new window or the new height of the root, so
 * both ask the same question. An image that loads changes the height alone, and starts the count
 * again.
 */
export const SETTLE = `(() => {
  const root = document.documentElement;
  // Taken once: a page that names an element adoptedStyleSheets would hide the document's member.
  const { get, set } = Object.getOwnPropertyDescriptor(Document.prototype, "adoptedStyleSheets");
  const own = new CSSStyleSheet();
  own.replaceSync("@layer{:root{box-sizing:border-box!important;min-height:0!important;max-height:${OWN_HEIGHT}px!important}}");
  let width = innerWidth;
  let height = innerHeight;
  let seen = 0;
  let followed = 0;
  const look = () => {
    const now = root.getBoundingClientRect().height;
    const resized = innerHeight !== height && innerWidth === width;
    if (now !== seen || resized) followed = now !== seen && resized ? followed + 1 : 0;
    width = innerWidth;
    height = innerHeight;
    seen = now;
    if (followed === 2) get.call(document).push(own);
  };
  new ResizeObserver(look).observe(root);
  addEventListener("resize", look);
  return () => {
    followed = 0;
    set.call(document, get.call(document).filter((sheet) => sheet !== own));
  };
})()`;
