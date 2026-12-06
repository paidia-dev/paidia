// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * One item in its frame (docs/plan.md D40, D65, D69, D118, D126): what an output pane and
 * `<paidia-items>` draw for each item. The frame keeps what every kind shares: hover and focus
 * on the item mark its source in the editor, `pg-linked` and `pg-marked` follow the document,
 * the item's buttons (`act`). Text and ANSI are drawn here, in the base; any other kind is a
 * view of its own (`items/`), loaded with the first item of its kind.
 */
import { parseAnsi } from "../core/ansi.ts";
import type { Translator } from "../core/i18n.ts";
import type { CatalogView } from "../kernel/index.ts";
import { siteGate } from "./site-gate.ts";
import type { Item, Range } from "../protocol/index.ts";
import { type Entry, h, outputSink, set } from "./dom.ts";
import { type Linker, linkState } from "./linker.ts";
import type { ItemView } from "./items/types.ts";

/** What an item frame needs of where it is shown. Each is read at every update. */
export interface ItemEnv {
  catalog(): CatalogView;
  /** The id of the package that produced the items. */
  language(): string | undefined;
  translator(): Translator;
  /** What items link to; none where there is no playground. */
  linker(): Linker | undefined;
  /** Whether the item's buttons work now (its snapshot is live and it has an id). */
  live(item: Item): boolean;
  /** Runs an action of an item. */
  act(item: Item, action: string, args: unknown, event: Event | undefined): void;
  /**
   * Whether the items come from the site's own code and package, so a view the site wrote may
   * draw them (D124): false for foreign code or a foreign package, and for items the site only
   * holds (a stored snapshot).
   */
  owned(): boolean;
  /** The element whose light DOM holds a site's view, so the site's stylesheet reaches it; none where there is none. */
  owner(): HTMLElement | undefined;
}

const PLAIN = new Set(["text/plain", "text/x-ansi"]);

/** Whether every item is of a kind the base draws. */
export const plain = (items: readonly Item[]): boolean => items.every((i) => PLAIN.has(i.kind));

export function createItemEntry(env: ItemEnv, first: Item): Entry<Item> {
  const frame = h("div", { part: "item", class: "pg-item-frame" });
  // The body adds no box: a view's own element is the item.
  const body = h("div", { class: "pg-item-body" });
  const actions = h("div", { class: "pg-actions", part: "actions" });
  frame.append(body);
  let current = first;
  let kind: string | undefined;
  let text: { content: HTMLElement; sink?: ReturnType<typeof outputSink> } | undefined;
  let shown: Item | undefined;
  let view: ItemView | undefined;
  let loading: string | undefined;
  let destroyed = false;
  let offered = "";
  // The editor shows a part's ranges while one is hovered or focused, else the item's source
  // while the pointer or focus is on the item: one place decides, whatever order the events
  // of the item and its part come in.
  let part: readonly Range[] = [];
  let inside = false;
  let told = "[]";
  const outer = () => env.linker();
  const apply = () => {
    const source = current.source;
    const ranges = part.length > 0 ? part : inside && source ? [source] : [];
    const key = JSON.stringify(ranges);
    if (key === told) return;
    told = key;
    outer()?.show(ranges);
  };
  const setPart = (ranges: readonly Range[], scroll?: boolean) => {
    part = ranges;
    if (scroll) outer()?.show(ranges, true);
    apply();
  };
  const inOrOut = (on: boolean) => () => {
    inside = on;
    apply();
  };
  frame.addEventListener("mouseenter", inOrOut(true));
  frame.addEventListener("mouseleave", inOrOut(false));
  frame.addEventListener("focusin", inOrOut(true));
  frame.addEventListener("focusout", inOrOut(false));

  function drawText(item: Item): void {
    if (!text || shown?.kind !== item.kind) {
      text?.sink?.destroy();
      const content =
        item.kind === "text/x-ansi"
          ? h("pre", {
              class: `pg-item pg-item-ansi pg-${(item.data as { stream: string }).stream}`,
              part: "item-ansi",
            })
          : h("pre", { class: "pg-item pg-item-text", part: "item-text" });
      text = { content, ...(item.kind === "text/plain" ? { sink: outputSink(content) } : {}) };
      body.replaceChildren(content);
    }
    if (item.kind === "text/x-ansi") {
      const data = item.data as { text: string; stream: string };
      if (shown?.data !== item.data) {
        text.content.replaceChildren(
          ...parseAnsi(data.text).map((run) =>
            run.classes
              ? h("span", { class: run.classes }, run.text)
              : document.createTextNode(run.text),
          ),
        );
        set(text.content, "class", `pg-item pg-item-ansi pg-${data.stream}`);
      }
    } else {
      const next = String(item.data);
      const was = text.sink?.text ?? "";
      if (next.startsWith(was)) text.sink?.append(next.slice(was.length));
      else text.sink?.set(next);
    }
  }

  function drawView(first: Item): void {
    // A kind the site wrote a view for, whose item the kernel checked and froze: the site's view
    // draws it. Anything else is the framework's (D124).
    const site = env.owner() ? siteGate.check?.(first, env.owned()) : undefined;
    const item = site?.item ?? first;
    const drawn = site ? `site ${item.kind}` : item.kind;
    if (kind !== drawn) {
      view?.destroy();
      view = undefined;
      text?.sink?.destroy();
      text = undefined;
      body.replaceChildren();
    }
    kind = drawn;
    if (view) {
      view.update(item);
      return;
    }
    if (loading === drawn) return;
    const wanted = drawn;
    loading = wanted;
    // The view's chunk, with the host that gives it its context, loads with the first item of its kind.
    void import("./items/host.ts")
      .then((m) =>
        m.mountItemView(body, item, { env, current: () => current, outer, setPart }, site?.view),
      )
      .then(
        (mounted) => {
          if (destroyed || loading !== wanted) {
            mounted.destroy();
            return;
          }
          loading = undefined;
          view = mounted;
          // The item may have changed while the view loaded.
          drawView(current);
        },
        () => {
          if (loading === wanted) loading = undefined;
        },
      );
  }

  return {
    node: frame,
    update(item) {
      current = item;
      if (PLAIN.has(item.kind)) {
        if (kind !== item.kind || !text) {
          view?.destroy();
          view = undefined;
          loading = undefined;
        }
        drawText(item);
      } else drawView(item);
      if (PLAIN.has(item.kind)) kind = item.kind;
      shown = item;
      // Hover, focus and the page's marks.
      const range = item.source;
      const state = range ? linkState(outer(), range) : { linked: false, marked: false };
      frame.classList.toggle("pg-linked", state.linked);
      frame.classList.toggle("pg-marked", state.marked);
      // The actions: buttons that act on this item while it is live.
      const list = item.actions ?? [];
      if (list.length === 0) {
        actions.remove();
        offered = "";
      } else {
        const live = env.live(item);
        const signature = JSON.stringify([live, list.map((a) => [a.id, a.title])]);
        // The buttons stay as they are (and keep focus) unless what they offer changed.
        if (signature !== offered) {
          offered = signature;
          actions.replaceChildren(
            ...list.map((a, index) =>
              h(
                "button",
                {
                  type: "button",
                  class: "pg-action",
                  part: "action",
                  "data-pg-act": "run",
                  disabled: !live,
                  onclick: (event: Event) =>
                    // Ids need not be unique (docs/protocol.md): the button's own action, by place.
                    env.act(current, a.id, current.actions?.[index]?.args, event),
                },
                a.title,
              ),
            ),
          );
        }
        if (!actions.parentNode) frame.append(actions);
      }
    },
    destroy() {
      destroyed = true;
      text?.sink?.destroy();
      view?.destroy();
      if (told !== "[]") outer()?.show([]);
    },
  };
}
