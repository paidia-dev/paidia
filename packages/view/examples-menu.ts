// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The examples (docs/plan.md D116, D223): a button that opens a menu of them. Moving through the
 * menu changes nothing; a press on an example puts it in the place of the code, and the focus goes
 * back to the button.
 *
 * It is the menu button of the ARIA patterns, not a listbox: an example is something to do, and none
 * is "selected" once the reader has edited it. The menu is a `popover`: over everything, closed by a
 * press elsewhere, and at its button where the browser anchors one element to another (else in the
 * middle of the window).
 *
 * Its keys: Enter, Space and the down arrow open it at the first example, the up arrow at the last. In
 * it the arrows go round, Home and End go to the ends, letters to the next example that begins with
 * them; Escape closes it, Tab closes it and goes on from the button.
 */
import type { BoundControl } from "../core/controls/index.ts";
import type { ControlEnv, DrawnControl, ExampleEntry } from "./controls.ts";
import { buttonNames, h, set, setText } from "./dom.ts";

let nextId = 0;

/** Letters typed within this time of each other are one word, in milliseconds. */
const TYPED_MS = 500;

export function drawExamples(bound: BoundControl, env: ControlEnv): DrawnControl {
  const uid = `pg-examples-${++nextId}`;
  let hidden = true;
  let listed = "";
  let items: readonly HTMLButtonElement[] = [];
  let typed = { text: "", at: Number.NEGATIVE_INFINITY };

  const label = document.createTextNode("");
  const button = h(
    "button",
    {
      type: "button",
      ...buttonNames("examples"),
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      "aria-controls": uid,
      onkeydown: (event: KeyboardEvent) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        menu.showPopover();
        items.at(event.key === "ArrowUp" ? -1 : 0)?.focus();
      },
    },
    h("slot", { name: "examples-icon" }),
    h(
      "span",
      { class: "pg-label", part: "examples-label" },
      h("slot", { name: "examples-label" }, label),
    ),
  );
  const menu = h("div", {
    class: "pg-menu",
    part: "examples-menu",
    id: uid,
    role: "menu",
    popover: "auto",
    onbeforetoggle: (event: ToggleEvent) => {
      const open = event.newState === "open";
      set(button, "aria-expanded", String(open));
      // The browser gives the focus to this one as the menu opens.
      if (items[0]) set(items[0], "autofocus", open);
    },
    onkeydown: (event: KeyboardEvent) => move(event),
  });
  button.popoverTargetElement = menu;
  button.style.setProperty("anchor-name", `--${uid}`);
  menu.style.setProperty("position-anchor", `--${uid}`);

  /** Closes the menu; the focus is on the button, also where a press gives a button none (Safari). */
  function close(): void {
    menu.hidePopover();
    button.focus({ preventScroll: true });
  }
  function move(event: KeyboardEvent): void {
    const at = items.indexOf(event.target as HTMLButtonElement);
    const { key } = event;
    if (at < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    // On from the button.
    if (key === "Tab") {
      close();
      return;
    }
    let to: HTMLElement | undefined;
    if (key === "ArrowDown") to = items[(at + 1) % items.length];
    else if (key === "ArrowUp") to = items.at(at - 1);
    else if (key === "Home") to = items[0];
    else if (key === "End") to = items.at(-1);
    else if (key === "Enter") {
      // Still held from the press that opened the menu: it chooses nothing.
      if (event.repeat) event.preventDefault();
      return;
    } else if (key === "Escape") close();
    else if ([...key].length === 1 && key !== " ") to = named(key, at);
    else return;
    event.preventDefault();
    // Taken: a dialog around the playground, or the full window (D173), stays.
    event.stopPropagation();
    to?.focus();
  }
  /** The example that begins with what was typed: the next one for a first letter, this one too after. */
  function named(key: string, at: number): HTMLElement | undefined {
    const now = performance.now();
    const more = now - typed.at < TYPED_MS;
    typed = { text: (more ? typed.text : "") + key.toLocaleLowerCase(), at: now };
    const from = more ? at : at + 1;
    return [...items.slice(from), ...items.slice(0, from)].find((item) =>
      item.textContent?.toLocaleLowerCase().startsWith(typed.text),
    );
  }

  const draw = (example: ExampleEntry & { label: string }) =>
    h(
      "button",
      {
        type: "button",
        ...buttonNames("example"),
        role: "menuitem",
        tabindex: -1,
        onclick: (event: Event) => {
          close();
          env.examples?.choose(example, event);
        },
      },
      example.label,
    );
  return {
    node: h("span", { class: "pg-menu-control" }, button, menu),
    get hidden() {
      return hidden;
    },
    update() {
      const s = bound.state(env.translator());
      hidden = s.hidden === true;
      if (hidden) return;
      setText(label, s.label);
      for (const name of ["aria-label", "title"]) set(button, name, s.label);
      set(menu, "aria-label", s.label);
      set(button, "disabled", env.disabled?.() ?? false);
      const t = env.translator();
      const list = (env.examples?.list() ?? []).map((example, i) => ({
        ...example,
        label: example.label ?? t("exampleN", { n: i + 1 }),
      }));
      const signature = JSON.stringify(list);
      if (signature === listed) return;
      listed = signature;
      items = list.map(draw);
      menu.replaceChildren(...items);
    },
    destroy() {},
  };
}
