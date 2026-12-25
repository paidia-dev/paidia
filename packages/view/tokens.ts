// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The page's design tokens and colour scheme where an item is shown (docs/plan.md D39, D132, D140,
 * D202): what a renderer frame and an SVG item are given, and what tells that they changed. The view
 * reads them, since it is the one in the page; the kernel only bounds what it hands a frame, and
 * `data` only puts values in place (`themeSvg`).
 */
import { drawnIn } from "./dom.ts";

/**
 * The value of design token `name` (without `--pg-`) at `element`: the page's `--pg-<name>`, else
 * the default `--pgd-<name>`. A `light-dark()` or `color-mix()` default, or `currentColor`, stays
 * unresolved in a custom property, so a colour is read back through a probe's computed `color`.
 */
export function tokenAt(element: Element, name: string): string {
  const style = getComputedStyle(element);
  const raw =
    style.getPropertyValue(`--pg-${name}`).trim() || style.getPropertyValue(`--pgd-${name}`).trim();
  if (!/light-dark\(|color-mix\(|currentcolor/i.test(raw)) return raw;
  return colorAt(element, `var(--pg-${name}, var(--pgd-${name}))`) || raw;
}

/** The colour that the text `color` of a style stands for where `element` is. */
function colorAt(element: Element, color: string): string {
  const probe = element.ownerDocument.createElement("span");
  probe.style.color = color;
  // Beside the element, not in it: an `<img>` renders no children, so a probe in one has no style.
  const parent: ParentNode = element.parentNode ?? element;
  parent.append(probe);
  const used = getComputedStyle(probe).color;
  probe.remove();
  return used;
}

/** The colour scheme in use where `element` is. */
export const schemeAt = (element: Element): "light" | "dark" =>
  colorAt(element, "light-dark(rgb(1, 1, 1), rgb(2, 2, 2))") === "rgb(2, 2, 2)" ? "dark" : "light";

/** The tokens `names` (`--pg-<name>`), each that has a value, as `token` reads one. */
export function tokensOf(
  names: readonly string[],
  token: (name: string) => string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = token(name.replace(/^--pg-/, ""));
    if (value) out[name] = value;
  }
  return out;
}

/** Reads the page's look at an element, and watches what it read, until `stop()`. */
export interface ThemeWatch {
  /** The value of design token `name` (without `--pg-`) there. */
  token(name: string): string;
  /** Calls `changed`, and looks again at what is around the element: it may have been moved. */
  look(): void;
  stop(): void;
}

/**
 * Calls `changed` when `element` stands in another look than before, whatever switched it: an attribute,
 * a sheet that came later, the reader's system, a script. A hidden element beside it inherits the
 * values, each with a transition of a millisecond, and the browser tells when one begins, also where
 * the reader asked for less motion. Four things that does not tell are looked for:
 *
 * - The colour behind (`groundAt`) is not inherited: an attribute that sites switch a theme with
 *   changes on an element around.
 * - What is not drawn (a closed `<details>`, another tab) begins no transition: it comes into view.
 * - The reader's system changes its scheme: a busy Firefox now and then begins no transition for it.
 * - A page that fades from one look to the other: the values are read again as the fade ends.
 */
export function watchTheme(element: Element, changed: () => void): ThemeWatch {
  const probe = element.ownerDocument.createElement("span");
  // Above what a sheet says of every element, as a site's `* { transition: none !important }`.
  const style = (name: string, value: string) => probe.style.setProperty(name, value, "important");
  style("position", "absolute");
  style("visibility", "hidden");
  // Of the scheme alone: a value may hold a `light-dark()` as it was written.
  style("outline-color", "light-dark(#fff, #000)");
  style("transition", "none 1ms");
  style("transition-behavior", "allow-discrete");
  /** What the probe has a transition for: these, and the tokens that were read. */
  const watched = new Set(["color", "outline-color"]);
  const arm = () => style("transition-property", [...watched].join());
  arm();

  let stopped = false;
  let frame = 0;
  let due = 0;
  const around: Element[] = [];
  const fades = new WeakSet<Animation>();
  const again = () => {
    if (stopped) return;
    changed();
    for (const node of around)
      for (const fade of node.getAnimations())
        if (fade instanceof CSSTransition && !fades.has(fade)) {
          fades.add(fade);
          fade.finished.then(soon, soon);
        }
  };
  // One switch changes many values, and tells each.
  const soon = () => {
    cancelAnimationFrame(due);
    due = requestAnimationFrame(again);
  };
  probe.addEventListener("transitionrun", soon);
  const observer = new MutationObserver(soon);
  const seen = new IntersectionObserver((entries) => {
    if (entries.at(-1)?.isIntersecting) soon();
  });
  seen.observe(element);
  const system = matchMedia("(prefers-color-scheme: dark)");
  system.addEventListener("change", soon);

  // An item drawn with its pane may not be in the page yet: look again once it is.
  const settle = (tries: number) => {
    observer.disconnect();
    around.length = 0;
    for (let node = drawnIn(element); node; node = drawnIn(node)) {
      around.push(node);
      observer.observe(node, { attributeFilter: ["class", "data-theme", "style"] });
    }
    if (probe.nextSibling !== element) element.before(probe);
    changed();
    if (!element.isConnected && tries > 0) frame = requestAnimationFrame(() => settle(tries - 1));
  };
  return {
    token(name) {
      const value = tokenAt(element, name);
      if (value && /^[a-z0-9-]+$/.test(name) && !watched.has(`--pg-${name}`)) {
        watched.add(`--pg-${name}`).add(`--pgd-${name}`);
        arm();
      }
      return value;
    },
    look() {
      cancelAnimationFrame(frame);
      settle(60);
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(due);
      system.removeEventListener("change", soon);
      seen.disconnect();
      observer.disconnect();
      probe.remove();
    },
  };
}
