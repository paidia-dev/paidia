// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Tags on an item's text (docs/protocol.md §5.3, docs/plan.md D95): spans the worker lets the
 * reader point at, and the view of a `text/plain` item that has tags. The goals view and the code
 * view draw their tags with `wrapTags` and `tagger` from here.
 *
 * - A tag is a button (`role="button"`, `aria-expanded`, `aria-controls` naming the detail),
 *   underlined on hover and on focus. Its detail comes from the `steps` feature's `inspect` once
 *   the pointer or the focus rests on it `DETAIL_DELAY` ms, or at once on a click, Enter or Space
 *   (a screen reader's Enter is a click). The worker's Markdown becomes nodes in the kernel's one
 *   HTML sink (D122), in a live region that stays in the page, empty while nothing is shown.
 * - The tags of an item are one tab stop in a labelled group: the arrow keys move between them,
 *   Home and End go to the first and the last (WAI-ARIA's roving tab index). Escape closes the
 *   detail wherever the focus is (WCAG 1.4.13), until the pointer moves or a key asks again.
 * - A term that comes under a pointer that rests, as the pane scrolls or a detail closes, opens nothing
 *   until the pointer moves: what a key asked for stays.
 * - The detail stands below the item, and where the pane ends before that, at the pane's lower edge: what a
 *   press opens is seen. There it lies over the item's last lines in sight; the pane gives way to the term the
 *   keyboard is on, and the pointer's term may lie under it. A long one scrolls in itself.
 * - When the worker names where the tag is defined, the detail offers "Go to definition": the
 *   place is linked in the editor and scrolled into view.
 * - Without the `steps` feature, an output or an item id, the text is drawn without its tags.
 */
import { htmlSink } from "../../kernel/index.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import type { Item, Tag } from "../../protocol/index.ts";
import { buttonNames, h, isOver, set, stopWhileScrolling } from "../dom.ts";
import type { ItemCtx, ItemViewFactory } from "./types.ts";
import css from "./view-tags.css?raw";

/** Numbers the details' ids. */
let nextId = 0;

/** How long the pointer or the focus rests on a tag before its detail is asked for, in ms. */
export const DETAIL_DELAY = 300;

/** Where the pointer last was over an item with tags, or as it left one. A page has one pointer. */
let pointer: readonly [x: number, y: number] | undefined;

/** Whether the pointer has moved since: a browser sends its events too as the page moves under it. */
function moves({ clientX, clientY }: MouseEvent): boolean {
  const moved = pointer?.[0] !== clientX || pointer[1] !== clientY;
  pointer = [clientX, clientY];
  return moved;
}

/** Whether the item's tags can be pointed at: the detail has somewhere to come from. */
export const taggable = (ctx: ItemCtx, item: Item): boolean =>
  item.id !== undefined && ctx.output !== undefined && ctx.feature("steps") !== undefined;

/**
 * Wraps the text under `root` at the tags' ranges (offsets in the text `root` shows): each piece in
 * a `<span class="pg-tag" data-tag="id">`, the innermost tag where tags nest. Only text nodes are
 * split; the highlighter's spans stay as they were. One pass over the text and the tags, which
 * nest or stand apart (`checkTags`): the cuts in order, the tags that hold a place on a stack.
 */
export function wrapTags(root: Element, tags: readonly Tag[]): void {
  const cuts = [...new Set(tags.flatMap((t) => [t.from, t.to]))].sort((a, b) => a - b);
  // Outer tags first: by start, then the longer.
  const sorted = [...tags].sort((a, b) => a.from - b.from || b.to - a.to);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  const open: Tag[] = [];
  let next = 0;
  /** The innermost tag at `at`; `at` only grows from call to call. */
  const innermost = (at: number): Tag | undefined => {
    while (open.length > 0 && (open.at(-1) as Tag).to <= at) open.pop();
    for (; next < sorted.length && (sorted[next] as Tag).from <= at; next++) {
      const t = sorted[next] as Tag;
      if (t.to > at) open.push(t);
    }
    return open.at(-1);
  };
  let cut = 0;
  let offset = 0;
  for (const node of texts) {
    const start = offset;
    offset += node.data.length;
    const pieces: Text[] = [];
    let rest = node;
    let restStart = start;
    while (cut < cuts.length && (cuts[cut] as number) <= start) cut++;
    for (; cut < cuts.length && (cuts[cut] as number) < offset; cut++) {
      const at = cuts[cut] as number;
      const tail = rest.splitText(at - restStart);
      pieces.push(rest);
      rest = tail;
      restStart = at;
    }
    pieces.push(rest);
    let at = start;
    for (const piece of pieces) {
      const inner = piece.data.length > 0 ? innermost(at) : undefined;
      if (inner) {
        const span = h("span", {
          class: "pg-tag",
          part: "tag",
          role: "button",
          "aria-expanded": "false",
          "data-tag": inner.id,
          tabindex: -1,
        });
        piece.replaceWith(span);
        span.append(piece);
      }
      at += piece.data.length;
    }
  }
}

/** What the tags of one item's view do together. */
export interface Tagger {
  /** Call after the view drew (or drew again) its text with wrapped tags: the first is the tab stop. */
  drawn(): void;
  /**
   * Call on each update: in a new page language the group is named again and an open detail,
   * whose words are the old language's, closes.
   */
  translated(): void;
  destroy(): void;
}

/**
 * The behaviour of the wrapped tags under `area`: the detail after a rest or a key, in a region
 * after `area` inside `host`; the keys between tags; Escape. `item` is the item shown now.
 */
export function tagger(
  host: HTMLElement,
  area: HTMLElement,
  ctx: ItemCtx,
  item: () => Item,
): Tagger {
  addDefaultSheet(css);
  // The live region is in the page before anything is said in it, so it is announced.
  const detail = h("div", {
    class: "pg-tag-detail",
    part: "tag-detail",
    role: "status",
    id: `pg-tag-detail-${++nextId}`,
  });
  area.after(detail);
  const scrolling = stopWhileScrolling(detail);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking: AbortController | undefined;
  /** The tag whose detail is shown or asked for. */
  let on: HTMLElement | undefined;
  /** The tag that came under the pointer while it rested. */
  let came: HTMLElement | undefined;

  const tagsIn = () => [...area.querySelectorAll<HTMLElement>(".pg-tag")];
  const tagOf = (target: EventTarget | null): HTMLElement | undefined => {
    const span = target instanceof Element ? target.closest<HTMLElement>(".pg-tag") : null;
    return span && area.contains(span) ? span : undefined;
  };

  // Escape closes the detail wherever the focus is, the pointer resting on a tag too (WCAG 1.4.13).
  const dismiss = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    // Taken: a dialog around the playground, or the full window (D173), stays. Not the Escape of
    // what the page shows over it.
    if (!isOver(event, area)) event.preventDefault();
    hide();
  };
  function hide(): void {
    document.removeEventListener("keydown", dismiss);
    clearTimeout(timer);
    asking?.abort();
    asking = undefined;
    on?.classList.remove("pg-tag-on");
    on?.setAttribute("aria-expanded", "false");
    on = undefined;
    detail.replaceChildren();
  }

  const ask = async (span: HTMLElement, own: AbortController) => {
    const steps = ctx.feature("steps");
    const id = span.dataset["tag"];
    const of = item().id;
    if (!steps || !id || of === undefined || ctx.output === undefined) return;
    const answer = await steps.inspect(ctx.output, of, id, { signal: own.signal });
    if (own.signal.aborted) return;
    if (!answer) return hide();
    const { toNodes } = await htmlSink();
    if (own.signal.aborted) return;
    const body = h("div", { class: "pg-tag-text" });
    body.append(toNodes(answer.html, { foreign: ctx.foreign }));
    const place = answer.definition;
    const linker = ctx.linker;
    const go =
      place && place.part === undefined && linker
        ? h(
            "button",
            {
              type: "button",
              ...buttonNames("action"),
              onclick: () => {
                const line = linker.lineOffset?.() ?? 0;
                linker.show(
                  [
                    {
                      start: { line: place.start.line + line, character: place.start.character },
                      end: { line: place.end.line + line, character: place.end.character },
                    },
                  ],
                  true,
                );
              },
            },
            ctx.translator()("goToDefinition"),
          )
        : null;
    detail.replaceChildren(body, ...(go ? [go] : []));
    scrolling.look();
    span.setAttribute("aria-expanded", "true");
    // In a long pane it lies over the pane's end (`view-tags.css`): not over the term the keyboard is on.
    const under = span.getBoundingClientRect().bottom - detail.getBoundingClientRect().top;
    const pane = host.closest(".pg-sections") ?? host.closest(".pg-output");
    if (pane && under > 0 && span.matches(":focus-visible")) pane.scrollTop += under;
    document.addEventListener("keydown", dismiss);
  };

  /** Asks for the detail of `span`: after the rest, or at once. */
  const show = (span: HTMLElement, wait: number) => {
    if (span === on) return;
    hide();
    on = span;
    span.classList.add("pg-tag-on");
    const own = new AbortController();
    asking = own;
    timer = setTimeout(() => {
      // Cancelled, timed out or refused: no detail, and the tag stays as it was.
      ask(span, own).catch(() => {
        if (asking === own) hide();
      });
    }, wait);
  };

  const over = (event: MouseEvent) => {
    const span = tagOf(event.target);
    came = moves(event) ? undefined : span;
    if (span && !came) show(span, DETAIL_DELAY);
  };
  const moved = (event: MouseEvent) => {
    if (!moves(event) || !came) return;
    const span = came;
    came = undefined;
    if (span === tagOf(event.target)) show(span, DETAIL_DELAY);
  };
  /** A press: the detail at once, also of the tag whose detail is shown. */
  const press = (span: HTMLElement) => {
    hide();
    show(span, 0);
  };
  const clicked = (event: MouseEvent) => {
    const span = tagOf(event.target);
    if (span) press(span);
  };
  const away = (event: FocusEvent | MouseEvent) => {
    const to = event.relatedTarget;
    if (to instanceof Node && host.contains(to)) return;
    hide();
  };
  const left = (event: MouseEvent) => {
    // The item went from under a pointer that rests: the detail of the tag the keyboard is on stays.
    if (moves(event) || !on?.matches(":focus")) away(event);
  };
  /** Makes `span` the one tag in the tab order. */
  const stop = (span: HTMLElement) => {
    for (const t of tagsIn()) t.tabIndex = t === span ? 0 : -1;
  };
  const keys = (event: KeyboardEvent) => {
    const span = tagOf(event.target);
    if (!span) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      press(span);
      return;
    }
    const all = tagsIn();
    let next: HTMLElement | undefined;
    if (event.key === "Home") next = all[0];
    else if (event.key === "End") next = all.at(-1);
    else {
      const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
      if (!forward && event.key !== "ArrowLeft" && event.key !== "ArrowUp") return;
      let i = all.indexOf(span);
      // The pieces of one tag (a nested tag splits its outer) are one stop.
      do i += forward ? 1 : -1;
      while (all[i]?.dataset["tag"] === span.dataset["tag"]);
      next = all[i];
    }
    event.preventDefault();
    if (!next) return;
    stop(next);
    next.focus();
  };
  const focused = (event: FocusEvent) => {
    const span = tagOf(event.target);
    if (!span) return;
    stop(span);
    show(span, DETAIL_DELAY);
  };

  area.addEventListener("mouseover", over);
  area.addEventListener("click", clicked);
  area.addEventListener("focusin", focused);
  area.addEventListener("keydown", keys);
  host.addEventListener("mousemove", moved);
  host.addEventListener("mouseleave", left);
  host.addEventListener("focusout", away);

  /** The language the group was named in. */
  let named: string | undefined;
  const name = () => {
    named = ctx.translator().lang;
    area.setAttribute("aria-label", ctx.translator()("tagged"));
  };

  return {
    drawn() {
      hide();
      const all = tagsIn();
      for (const t of all) t.setAttribute("aria-controls", detail.id);
      const [first] = all;
      if (first) first.tabIndex = 0;
      // The tags are one tab stop in a group of their own, named for assistive technology.
      if (first) {
        area.setAttribute("role", "group");
        name();
      } else {
        named = undefined;
        area.removeAttribute("role");
        area.removeAttribute("aria-label");
      }
    },
    translated() {
      if (named === undefined || named === ctx.translator().lang) return;
      hide();
      name();
    },
    destroy() {
      hide();
      scrolling.stop();
      detail.remove();
      area.removeEventListener("mouseover", over);
      area.removeEventListener("click", clicked);
      area.removeEventListener("focusin", focused);
      area.removeEventListener("keydown", keys);
      host.removeEventListener("mousemove", moved);
      host.removeEventListener("mouseleave", left);
      host.removeEventListener("focusout", away);
    },
  };
}

/** A `text/plain` item with tags: the text, its tags pointed at. */
const view: ItemViewFactory = (host, first, ctx) => {
  const text = h("span");
  // The page names the group of the tags, so the item's language is on the text alone.
  const pre = h("pre", { class: "pg-item pg-item-text", part: "item-text" }, text);
  host.replaceChildren(pre);
  let current = first;
  let shown: Item | undefined;
  let tagged = false;
  const tags = tagger(host, pre, ctx, () => current);
  return {
    update(item) {
      current = item;
      set(text, "lang", item.lang);
      tags.translated();
      const now = taggable(ctx, item);
      if (shown && shown.data === item.data && shown.tags === item.tags && tagged === now) return;
      shown = item;
      tagged = now;
      text.replaceChildren(String(item.data));
      if (now) wrapTags(text, item.tags ?? []);
      tags.drawn();
    },
    destroy() {
      tags.destroy();
      pre.remove();
    },
  };
};

export default view;
