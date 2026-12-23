// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The page's design tokens and colour scheme where an item is shown (docs/plan.md D39, D132, D140,
 * D202): what a renderer frame and an SVG item are given. The view reads them, since it is the one
 * in the page; the kernel only bounds what it hands a frame, and `data` only puts values in place
 * (`themeSvg`).
 */
import { themeSvg } from "../data/svg.ts";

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

/** The tokens `names` (`--pg-<name>`) at `element`, each that has a value. */
export function tokensAt(element: Element, names: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = tokenAt(element, name.replace(/^--pg-/, ""));
    if (value) out[name] = value;
  }
  return out;
}

/** `themeSvg` with the values computed for `element`. */
export function themeSvgFor(svg: string, element: Element): string {
  return themeSvg(svg, (name) => tokenAt(element, name), getComputedStyle(element).color);
}

/** The colour behind `element`: the nearest around it that lets nothing through, if there is one. */
export function groundAt(element: Element): string | undefined {
  for (let node: Node | null = element; node; ) {
    if (node instanceof Element) {
      const colour = getComputedStyle(node).backgroundColor;
      if (colour && !/^rgba|\/|^transparent$/.test(colour)) return colour;
    }
    node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
  }
  return undefined;
}

/** Watches what gives the tokens their values at an element, until `stop()`. */
export interface ThemeWatch {
  /** Calls `changed`, and looks again at which elements are around: one may have been moved. */
  look(): void;
  stop(): void;
}

/**
 * Calls `changed` when the colour scheme changes, or an attribute that a site switches its theme with
 * on an element around `element`: the playground's, the page's root, or one between.
 */
export function watchTheme(element: Element, changed: () => void): ThemeWatch {
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", changed);
  const observer = new MutationObserver(changed);
  let frame = 0;
  // An item drawn with its pane may not be in the page yet: look again once it is.
  const settle = (tries: number) => {
    observer.disconnect();
    for (let node: Node | null = element; node; ) {
      if (node instanceof Element)
        observer.observe(node, {
          attributes: true,
          attributeFilter: ["class", "data-theme", "style"],
        });
      node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
    }
    changed();
    if (!element.isConnected && tries > 0) frame = requestAnimationFrame(() => settle(tries - 1));
  };
  return {
    look() {
      cancelAnimationFrame(frame);
      settle(60);
    },
    stop() {
      cancelAnimationFrame(frame);
      scheme.removeEventListener("change", changed);
      observer.disconnect();
    },
  };
}
