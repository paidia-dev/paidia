/**
 * Which scrolls are under way (docs/plan.md D170). An editor that takes the drawn code's place keeps
 * what the reader sees by an instant scroll, and in Chromium and WebKit that one ends a smooth scroll,
 * such as a link's: it would stop halfway. The model watches from the moment it has a place for an
 * editor, as the editor's own chunk comes too late to see a scroll begin.
 */

/** Longer than between two frames of a scroll on a slow page: after it, a scroll without `scrollend` is over. */
const PAUSE = 1000;

/** What scrolled last and has not ended: when, and whether it scrolled before that too. */
const scrolls = new WeakMap<EventTarget, { at: number; again: boolean }>();

const seen = ({ target, type }: Event): void => {
  if (!target) return;
  const now = performance.now();
  if (type === "scrollend") scrolls.delete(target);
  else scrolls.set(target, { at: now, again: now - (scrolls.get(target)?.at ?? -PAUSE) < PAUSE });
};

export function watchScrolls(): void {
  for (const type of ["scroll", "scrollend"])
    globalThis.addEventListener?.(type, seen, { capture: true, passive: true });
}

/**
 * Whether `box`, the page's root or an element that scrolls, is in the middle of a scroll: one of several
 * steps. A scroll in one step, as the browser puts a page back where it was, has ended when it is seen;
 * Firefox sends no `scrollend` after that one.
 */
export const isScrolling = (box: Element): boolean => {
  const last = scrolls.get(box === document.scrollingElement ? document : box);
  return last?.again === true && performance.now() - last.at < PAUSE;
};
