// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Code, highlighted by its language's grammar (docs/protocol.md §5.3, docs/plan.md D112, D126),
 * shown as plain text while the grammar loads. Its `mappings` link ranges of this text with
 * ranges of the document, both ways: hovering a mapped piece marks its document range (a click
 * scrolls to it), and the pointer over the document marks the pieces mapped from there. Its tags
 * (D95) are pointed at as a tagged text's are, by `view-tags.ts`, fetched with the first code item
 * that has tags.
 */
import { offsetIn } from "../../core/ranges.ts";
import type { Item, KindData } from "../../protocol/index.ts";
import { h } from "../dom.ts";
import { linkState, paintBand } from "../linker.ts";
import type { ItemViewFactory } from "./types.ts";
import type { Tagger } from "./view-tags.ts";

/** The highlighter, a chunk of its own, fetched with the first code item (D112). */
const HIGHLIGHT = {
  load: () => import("../../core/highlight.ts").then((m) => m.highlighterOf),
};

type Code = KindData<"application/vnd.playground.code+json">;

/** The tags' module (D95), fetched with the first code item that has tags. */
const TAGS = { load: () => import("./view-tags.ts") };

/**
 * Splits the text nodes under `root` at the mappings' ranges (offsets in the text `root` shows)
 * and wraps each mapped piece in a `<span class="pg-map">` whose `data-maps` lists the mappings
 * it is in. Only text is split: the highlighter's spans stay as they were.
 */
export function wrapMappings(root: Element, ranges: readonly { from: number; to: number }[]): void {
  const cuts = [...new Set(ranges.flatMap((r) => [r.from, r.to]))].sort((a, b) => a - b);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  let offset = 0;
  for (const node of texts) {
    const start = offset;
    offset += node.data.length;
    const pieces: Text[] = [];
    let rest = node;
    let restStart = start;
    for (const cut of cuts.filter((c) => c > start && c < offset)) {
      const tail = rest.splitText(cut - restStart);
      pieces.push(rest);
      rest = tail;
      restStart = cut;
    }
    pieces.push(rest);
    let at = start;
    for (const piece of pieces) {
      const maps = ranges.flatMap((r, i) => (r.from <= at && at < r.to ? [i] : []));
      if (maps.length > 0) {
        const span = h("span", { class: "pg-map", "data-maps": maps.join(" "), tabindex: 0 });
        piece.replaceWith(span);
        span.append(piece);
      }
      at += piece.data.length;
    }
  }
}

const view: ItemViewFactory = (host, first, ctx) => {
  const code = h("code");
  const pre = h("pre", { class: "pg-item pg-item-code", part: "item-code" }, code);
  host.replaceChildren(pre);
  let current: Item = first;
  let data: Code | undefined;
  let linked = false;
  let tags: Item["tags"];
  let tagging: Tagger | undefined;
  /** The mappings hovered here, as indices; none when the pointer is elsewhere. */
  let here: number[] = [];

  const mappings = () => data?.mappings ?? [];

  /** Sets the classes of the mapped pieces: hovered here or linked now, and marked. */
  function refresh(): void {
    const states = mappings().map((m) => linkState(ctx.linker, m.to));
    for (const span of code.querySelectorAll<HTMLElement>(".pg-map")) {
      const maps = (span.dataset["maps"] ?? "").split(" ").map(Number);
      span.classList.toggle(
        "pg-linked",
        maps.some((i) => here.includes(i) || states[i]?.linked),
      );
      span.classList.toggle(
        "pg-marked",
        maps.some((i) => states[i]?.marked),
      );
      paintBand(
        span,
        ctx.linker,
        maps.flatMap((i) => mappings()[i]?.to ?? []),
      );
    }
  }

  /** Puts the text in, wrapping its mapped pieces once the highlighting is in. */
  function put(content: Node): void {
    if (!data) return;
    code.replaceChildren(content);
    const now = data;
    if (ctx.linker && mappings().length > 0 && code.textContent === now.text)
      wrapMappings(
        code,
        mappings().map((m) => ({
          from: offsetIn(now.text, m.from.start),
          to: offsetIn(now.text, m.from.end),
        })),
      );
    refresh();
    if (tags?.length && code.textContent === now.text)
      void TAGS.load().then((m) => {
        if (data !== now || !m.taggable(ctx, current)) return;
        m.wrapTags(code, tags ?? []);
        tagging ??= m.tagger(host, pre, ctx, () => current);
        tagging.drawn();
      });
  }

  async function highlight(now: Code): Promise<void> {
    const entry = await ctx.catalog.language(now.language).catch(() => undefined);
    if (!entry) return;
    const highlighterOf = await HIGHLIGHT.load();
    const highlighter = await highlighterOf(entry);
    if (data === now) put(highlighter.spans(entry.grammar, now.text));
  }

  const mapsAt = (target: EventTarget | null): number[] => {
    const span = target instanceof Element ? target.closest<HTMLElement>(".pg-map") : null;
    return span ? (span.dataset["maps"] ?? "").split(" ").map(Number) : [];
  };
  const show = (maps: number[], scroll = false) => {
    here = maps;
    ctx.linker?.show(
      maps.flatMap((i) => {
        const m = mappings()[i];
        return m ? [m.to] : [];
      }),
      scroll,
    );
    refresh();
  };
  code.addEventListener("mouseover", (e) => {
    const maps = mapsAt(e.target);
    if (maps.join() !== here.join()) show(maps);
  });
  code.addEventListener("mouseleave", () => show([]));
  code.addEventListener("focusin", (e) => show(mapsAt(e.target)));
  code.addEventListener("focusout", () => show([]));
  code.addEventListener("click", (e) => {
    const maps = mapsAt(e.target);
    if (maps.length > 0) show(maps, true);
  });
  code.addEventListener("keydown", (e) => {
    const maps = mapsAt(e.target);
    if (e.key === "Enter" && maps.length > 0) show(maps, true);
  });

  return {
    update(item) {
      current = item;
      tagging?.translated();
      const now = item.data as Code;
      if (now !== data || linked !== !!ctx.linker || item.tags !== tags) {
        data = now;
        linked = !!ctx.linker;
        tags = item.tags;
        here = [];
        put(document.createTextNode(now.text));
        void highlight(now).catch(() => {});
      }
      refresh();
    },
    destroy() {
      data = undefined;
      tagging?.destroy();
      pre.remove();
    },
  };
};

export default view;
