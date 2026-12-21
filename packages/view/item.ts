// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * One item in its frame (docs/plan.md D40, D65, D69, D118, D126): what an output pane and
 * `<paidia-items>` draw for each item. The frame keeps what every kind shares: hover and focus
 * on the item mark its source in the editor, `pg-linked` and `pg-marked` follow the document,
 * the item's buttons (`act`). Text without tags and ANSI are drawn here, in the base; any other
 * kind, and text with tags (D95), is a view of its own (`items/`), loaded with the first item of
 * its kind.
 */
import { openEscapeAt, parseAnsi, sgrAt } from "../protocol/ansi.ts";
import type { Translator } from "../core/i18n.ts";
import type { CatalogView } from "../kernel/index.ts";
import type { Item, Range } from "../protocol/index.ts";
import { type Entry, h, outputSink, set } from "./dom.ts";
import { siteViews } from "./site-views.ts";
import { type Linker, linkState, paintBand } from "./linker.ts";
import type { ItemView } from "./items/types.ts";

/** What an item frame needs of where it is shown. Each is read at every update. */
export interface ItemEnv {
  catalog(): CatalogView;
  /** The id of the package that produced the items. */
  language(): string | undefined;
  /** Whether the items may come from foreign code or a foreign package (D115). */
  foreign(): boolean;
  translator(): Translator;
  /** What items link to; none where there is no playground. */
  linker(): Linker | undefined;
  /** The output the items belong to; none where they belong to none. */
  output(): string | undefined;
  /** The items shown there, in order. */
  items(): readonly Item[];
  /** Whether the item's buttons work now (its snapshot is live and it has an id). */
  live(item: Item): boolean;
  /** Runs an action of an item. */
  act(item: Item, action: string, args: unknown, event: Event | undefined): void;
  /**
   * The element whose light DOM holds a view the site wrote, so the site's stylesheet reaches it
   * (D124); none where there is none, and none when the items may come from foreign code or a
   * foreign package, or are items the site only holds (a stored snapshot): no site view draws
   * those.
   */
  siteOwner(): HTMLElement | undefined;
  /** The playground that produced the items, for its features' APIs (D152); none where none did. */
  playground(): object | undefined;
  /** An item's view is drawn: its frame has `data-pg-waits` until then, for good if the view cannot load. */
  viewDrawn?(): void;
}

/**
 * The API of a feature `pg` installed, for an item view (D152), the site's included: only a frozen
 * one (every built-in's is, D137), never loaded for the view.
 */
export function frozenFeature(pg: object, name: string): unknown {
  const api = (pg as { installed?: (name: string) => unknown }).installed?.(name);
  return typeof api === "object" && api !== null && Object.isFrozen(api) ? api : undefined;
}

const PLAIN = new Set(["text/plain", "text/x-ansi"]);

/** Whether the base draws `item` itself: ANSI, and plain text without tags (D95). */
const asText = (item: Item): boolean =>
  PLAIN.has(item.kind) && !(item.kind === "text/plain" && item.tags?.length);

/** The host of every other kind's view, with the table that picks it: one chunk (D126, D140). */
const HOST = { load: () => import("./items/host.ts").then((m) => m.mountItemView) };

/** Whether every item is of a kind the base draws. */
export const plain = (items: readonly Item[]): boolean => items.every(asText);

/** ANSI text as nodes: a span for each run with a style, text for the rest. */
const drawn = (text: string): (HTMLElement | Text)[] =>
  parseAnsi(text).map((run) =>
    run.classes ? h("span", { class: run.classes }, run.text) : document.createTextNode(run.text),
  );

/**
 * Whether the cut between `last` and `next`, of one style, is inside a word that may be drawn as a
 * whole only: an Arabic word, a Hindi syllable, a joined emoji. `next` then goes into the text that
 * is there, as WebKit shapes each node by itself. Any other text is a node of its own: Firefox
 * tells a screen reader a node that is added, but all of one that grows.
 */
const goesOn = (last: ChildNode | null, next: ChildNode | undefined): last is ChildNode => {
  if (!last || !next || (last as HTMLElement).className !== (next as HTMLElement).className)
    return false;
  const cut = `${last.textContent?.slice(-1)}${next.textContent?.slice(0, 1)}`;
  return !/\s/.test(cut) && /[^!-~]/.test(cut);
};

/**
 * Draws a text with SGR escapes into `target`, again and again as it grows: only what was added is
 * read and appended (D177), so what is there keeps its nodes and the reader's selection. A text that
 * does not go on from the last one is drawn anew.
 */
function ansiSink(target: HTMLElement): (text: string) => void {
  /** The text the nodes hold for good, and the style in force at its end, as an escape. */
  let settled = "";
  let style = "";
  /** What comes after it: an escape or a surrogate pair begun, drawn as it is until its rest comes. */
  let open: ChildNode[] = [];
  return (text) => {
    for (const node of open) node.remove();
    if (!text.startsWith(settled)) {
      target.replaceChildren();
      settled = style = "";
    }
    const added = text.slice(settled.length);
    const begun = openEscapeAt(added);
    const end = begun < 0 ? added.length - (/[\ud800-\udbff]$/.test(added) ? 1 : 0) : begun;
    const more = style + added.slice(0, end);
    const nodes = drawn(more);
    const last = target.lastChild;
    if (goesOn(last, nodes[0]))
      ((last.firstChild ?? last) as Text).appendData(nodes.shift()?.textContent ?? "");
    target.append(...nodes);
    settled = text.slice(0, settled.length + end);
    style = sgrAt(more);
    open = drawn(style + added.slice(end));
    target.append(...open);
  };
}

export function createItemEntry(env: ItemEnv, first: Item): Entry<Item> {
  const frame = h("div", { part: "item", class: "pg-item-frame" });
  // The body adds no box: a view's own element is the item.
  const body = h("div", { class: "pg-item-body" });
  const actions = h("div", { class: "pg-actions", part: "actions" });
  frame.append(body);
  let current = first;
  let kind: string | undefined;
  let text:
    | {
        content: HTMLElement;
        sink?: ReturnType<typeof outputSink>;
        ansi?: ReturnType<typeof ansiSink>;
      }
    | undefined;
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
      text = {
        content,
        ...(item.kind === "text/plain"
          ? { sink: outputSink(content) }
          : { ansi: ansiSink(content) }),
      };
      body.replaceChildren(content);
    }
    if (item.kind === "text/x-ansi") {
      const data = item.data as { text: string; stream: string };
      if (shown?.data !== item.data) {
        text.ansi?.(data.text);
        set(text.content, "class", `pg-item pg-item-ansi pg-${data.stream}`);
      }
    } else {
      const next = String(item.data);
      const was = text.sink?.text ?? "";
      // The first text is there at once, so an item never shows empty; what is added comes by frame.
      if (was !== "" && next.startsWith(was)) text.sink?.append(next.slice(was.length));
      else text.sink?.set(next);
    }
  }

  function drawView(item: Item): void {
    // A kind's view replaces what was drawn, the base's text too (a text that gained tags).
    if (kind !== item.kind || text) {
      view?.destroy();
      view = undefined;
      text?.sink?.destroy();
      text = undefined;
      body.replaceChildren();
    }
    if (view) {
      view.update(item);
      return;
    }
    if (loading === item.kind) return;
    const wanted = item.kind;
    loading = wanted;
    set(frame, "data-pg-waits", true);
    // The view's chunk, with the host that gives it its context, loads with the first item of its kind.
    void HOST.load()
      .then((mountItemView) =>
        mountItemView(
          body,
          current,
          { env, current: () => current, outer, setPart },
          siteViews.size > 0,
        ),
      )
      .then(
        (mounted) => {
          if (destroyed || loading !== wanted || current.kind !== wanted || asText(current)) {
            mounted.destroy();
            return;
          }
          loading = undefined;
          view = mounted;
          view.update(current);
          set(frame, "data-pg-waits", false);
          env.viewDrawn?.();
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
      if (asText(item)) {
        if (kind !== item.kind || !text) {
          view?.destroy();
          view = undefined;
          loading = undefined;
          set(frame, "data-pg-waits", false);
        }
        drawText(item);
      } else drawView(item);
      kind = item.kind;
      shown = item;
      // Hover, focus and the page's marks.
      const range = item.source;
      const state = range ? linkState(outer(), range) : { linked: false, marked: false };
      frame.classList.toggle("pg-linked", state.linked);
      frame.classList.toggle("pg-marked", state.marked);
      paintBand(frame, outer(), range ? [range] : []);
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
