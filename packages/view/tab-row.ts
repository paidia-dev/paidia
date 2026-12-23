// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A row of tabs (docs/plan.md D118, D196): the outputs of a playground, or the playgrounds of a group.
 * It is one tab stop, the selected tab. The arrows go to the tab beside, as the row is drawn, and round
 * its ends; Home and End go to the first and the last. The tab that takes the focus is selected at
 * once: what it shows needs no waiting for.
 *
 * One alone is no choice: its name is a caption in the same place, no tab and no stop.
 */
import { buttonNames, h, keyedList, set, setText } from "./dom.ts";

export interface TabRowOptions<T> {
  /** What tells a tab from the others of its row. */
  key(tab: T): string;
  title(tab: T): string;
  /** The `id` of a tab, and of the panel it shows. */
  tabId(key: string): string;
  panelId(key: string): string;
  selected(): string | undefined;
  select(key: string): void;
}

export interface TabRow<T> {
  readonly node: HTMLElement;
  /** Draws these tabs, in this order; one alone as a caption. */
  set(tabs: readonly T[]): void;
}

/** Which of `count` tabs a key goes to from the one at `at`; undefined for a key that is not the row's. */
export function tabAfter(
  event: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">,
  at: number,
  count: number,
  rightToLeft: boolean,
): number | undefined {
  // With a modifier it is the browser's: Alt+Left is Back.
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return undefined;
  const onward = rightToLeft ? "ArrowLeft" : "ArrowRight";
  const back = rightToLeft ? "ArrowRight" : "ArrowLeft";
  if (event.key === onward) return (at + 1) % count;
  if (event.key === back) return (at - 1 + count) % count;
  if (event.key === "Home") return 0;
  return event.key === "End" ? count - 1 : undefined;
}

/** What the panel of one of `count` tabs is: of a caption, the group of that name. */
export const panelRole = (count: number): string => (count === 1 ? "group" : "tabpanel");

/** The name of one that is alone in its row. */
export const caption = (id?: string, text?: string): HTMLElement =>
  h("span", { class: "pg-caption", part: "caption", id }, text);

export function tabRow<T>(options: TabRowOptions<T>): TabRow<T> {
  const node = h("div", { class: "pg-tabs", part: "tabs" });
  let keys: readonly string[] = [];
  function move(event: KeyboardEvent, from: string): void {
    const rightToLeft = getComputedStyle(node).direction === "rtl";
    const to = keys[tabAfter(event, keys.indexOf(from), keys.length, rightToLeft) ?? -1];
    if (to === undefined) return;
    event.preventDefault();
    options.select(to);
    (tabs.nodeOf(to) as HTMLElement | undefined)?.focus();
  }
  const alone = () => keys.length === 1;
  // Another key, so that a tab whose neighbours go becomes a caption.
  const keyOf = (tab: T) => (alone() ? `caption ${options.key(tab)}` : options.key(tab));
  const tabs = keyedList<T>(node, null, keyOf, (first) => {
    const key = options.key(first);
    if (alone()) {
      const name = caption(options.tabId(key));
      return { node: name, update: (tab) => setText(name, options.title(tab)) };
    }
    const button = h("button", {
      type: "button",
      role: "tab",
      id: options.tabId(key),
      ...buttonNames("tab"),
      "aria-controls": options.panelId(key),
      onclick: () => options.select(key),
      onkeydown: (event: KeyboardEvent) => move(event, key),
    });
    return {
      node: button,
      update(tab) {
        setText(button, options.title(tab));
        const on = options.selected() === key;
        set(button, "aria-selected", on ? "true" : "false");
        set(button, "tabindex", on ? 0 : -1);
      },
    };
  });
  return {
    node,
    set(items) {
      keys = items.map(options.key);
      set(node, "role", alone() ? undefined : "tablist");
      tabs.set(items);
    },
  };
}
