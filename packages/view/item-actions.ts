// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The buttons that an item offers (docs/protocol.md §5.3, `actions`), and where the focus goes when a press
 * brings others (docs/plan.md D185). A button stays the same element, with the focus, while its item offers
 * the same action in the same words. One that goes with the focus leaves it to what stands in its place.
 */
import type { PlaygroundModel } from "../core/facade.ts";
import type { Item } from "../protocol/index.ts";
import { buttonNames, h, keyedList, set } from "./dom.ts";
import { focused, passFocus } from "./focus.ts";

type Action = NonNullable<Item["actions"]>[number];

/** Which action a button is, by the id that its item gave it. */
const idOf = new WeakMap<Element, string>();

/** The button that was pressed last, until its answer comes and leaves it there. */
let pressed: Element | undefined;

export interface ItemActions {
  readonly node: HTMLElement;
  /** Shows a button for each of `list`; `live`: they can be pressed now. */
  update(list: readonly Action[], live: boolean): void;
}

export function createItemActions(press: (action: Action, event: Event) => void): ItemActions {
  const node = h("div", { class: "pg-actions", part: "actions" });
  let live = false;
  /** The buttons can be pressed again: the answer of a press came, or a new run. */
  let answered = false;
  /** While a button has the focus it says that it cannot be pressed, and is not `disabled`, which would drop the focus. */
  const say = (button: HTMLElement): void => {
    const held = focused() === button;
    set(button, "disabled", !live && !held);
    set(button, "aria-disabled", !live && held && "true");
  };
  const buttons = keyedList<{ key: string; action: Action }>(
    node,
    null,
    ({ key }) => key,
    ({ action: first }) => {
      let action = first;
      const button = h(
        "button",
        {
          type: "button",
          ...buttonNames("action"),
          "data-pg-act": "run",
          onclick: (event: Event) => {
            if (button.getAttribute("aria-disabled") === "true") return;
            pressed = button;
            press(action, event);
          },
          onblur: () => say(button),
        },
        first.title,
      );
      idOf.set(button, first.id);
      return {
        node: button,
        update(next) {
          action = next.action;
          say(button);
          if (answered && pressed === button) pressed = undefined;
        },
      };
    },
  );
  // Enter held down is one press.
  node.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  });
  return {
    node,
    update(list, now) {
      answered = now && !live;
      live = now;
      // Neither ids nor words need be unique (docs/protocol.md): of two alike each has its button.
      const seen = new Map<string, number>();
      buttons.set(
        list.map((action) => {
          const name = JSON.stringify([action.id, action.title]);
          const nth = seen.get(name) ?? 0;
          seen.set(name, nth + 1);
          return { key: `${nth} ${name}`, action };
        }),
      );
    },
  };
}

/**
 * Draws the items of `root` with `draw`. The focus of a button of theirs that goes is then on the action
 * with the same id, else on the first: of what took the place of the button's item, of what follows it, of
 * what is before it, the nearest first. Without any it goes as any other (`focus.ts`).
 */
export function drawItems(root: Element, pg: PlaygroundModel | undefined, draw: () => void): void {
  const held = focused();
  const id = held && idOf.get(held);
  const frames = () => [...root.children].filter((child) => child.matches(".pg-item-frame"));
  const at = id === undefined ? -1 : frames().findIndex((frame) => frame.contains(held as Element));
  draw();
  if (at < 0 || !pg || held?.isConnected) return;
  const now = frames();
  const offered = [...now.slice(at), ...now.slice(0, at).reverse()].flatMap((frame) => [
    ...frame.querySelectorAll<HTMLElement>(":scope > .pg-actions > button"),
  ]);
  passFocus(offered.find((button) => idOf.get(button) === id) ?? offered[0], pg, held === pressed);
}
