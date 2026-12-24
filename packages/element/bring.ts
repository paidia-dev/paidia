/**
 * Brings the playground a share link names into the window (docs/plan.md D105), as the browser does the
 * element of a link to an `id`: once in the life of the page, out of a closed `<details>` and a tab that
 * is not shown, and never after the reader has scrolled, the window or a box the playground is in. An address
 * that names several brings the first in the page's order that opens a link, whichever loads first. The focus
 * stays where it is.
 */
import { sharedPart } from "../core/share-address.ts";
import { ATTRIBUTES } from "../data/attributes.ts";
import { attributeValue } from "./read.ts";
import type { TabsMembers } from "./specs.ts";

let brought = false;

/** What `host` is in, as the page draws it: through slots and out of shadow roots, the nearest first. */
function around(host: Element): Element[] {
  const boxes: Element[] = [];
  const over = (at: Element): Element | null => {
    const root = at.getRootNode();
    return at.assignedSlot ?? at.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  };
  for (let up = over(host); up; up = over(up)) boxes.push(up);
  return boxes;
}

/** What the page keeps closed around `host` is opened, from the outside in. */
async function reveal(host: HTMLElement): Promise<void> {
  for (const box of around(host).reverse())
    if (box instanceof HTMLDetailsElement) box.open = true;
    else if (box.getAttribute("hidden") === "until-found") box.removeAttribute("hidden");
    else if (box.localName === "paidia-tabs")
      await (box as HTMLElement & TabsMembers).show(host).catch(() => {});
}

export async function bringShared(host: HTMLElement): Promise<void> {
  if (brought) return;
  const beside = (host.getRootNode() as Document | ShadowRoot).querySelectorAll(host.localName);
  // A read-only playground opens no link.
  const opens = (other: Element) =>
    sharedPart(other.id) !== undefined &&
    attributeValue(other, ATTRIBUTES, "share") &&
    !attributeValue(other, ATTRIBUTES, "readonly") &&
    !other.matches(":disabled");
  if ([...beside].find(opens) !== host) return;
  brought = true;
  // The browser puts the reader back where they were.
  const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (visit?.type === "reload" || visit?.type === "back_forward") return;
  if (document.readyState === "loading")
    await new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve));
  const boxes = around(host);
  /** How far the window and each box around it are scrolled. */
  const places = () => [scrollY, ...boxes.map((box) => box.scrollTop)];
  const scrolled = () => places().some((top) => top !== 0);
  if (scrolled()) return;
  await reveal(host);
  if (scrolled()) return;
  const put = () => host.scrollIntoView({ block: "start", behavior: "instant" });
  put();
  if (document.readyState === "complete") return;
  // An image above that comes later moves it away where the browser does not hold the place (Safari).
  const [at, top] = [String(places()), host.getBoundingClientRect().top];
  addEventListener(
    "load",
    () => {
      if (String(places()) === at && Math.abs(host.getBoundingClientRect().top - top) > 1) put();
    },
    { once: true },
  );
}
