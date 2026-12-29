// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * Code, highlighted by its language's grammar (docs/protocol.md §5.3, docs/plan.md D112, D126),
 * shown as plain text while the grammar loads. Its `mappings` link ranges of this text with
 * ranges of the document, both ways: hovering a mapped range marks its document range (a click,
 * Enter or Space scrolls to it), and the pointer over the document marks the ranges mapped from
 * there. Its tags (D95) are pointed at as a tagged text's are, by `view-tags.ts`, fetched with the
 * first code item that has tags.
 */
import { codeText } from "../../core/code-text.ts";
import { offsetIn } from "../../core/ranges.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import type { Item, KindData } from "../../protocol/index.ts";
import { h, set } from "../dom.ts";
import { linkState, paintBand } from "../linker.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-code.css?raw";
import type { Tagger } from "./view-tags.ts";

/** The highlighter, a chunk of its own, fetched with the first code item (D112). */
const HIGHLIGHT = {
  load: () => import("../../core/highlight.ts").then((m) => m.highlighterOf),
};

type Code = KindData<"application/vnd.playground.code+json">;

/** The tags' module (D95), fetched with the first code item that has tags. */
const TAGS = { load: () => import("./view-tags.ts") };

/** A copy of `node` with the text from `from` to `to` of it alone, in the elements that text stands in. */
function cutOut(node: Node, from: number, to: number): Node {
  const copy = node.cloneNode();
  if (node instanceof Text) copy.textContent = node.data.slice(from, to);
  let at = 0;
  for (const child of node.childNodes) {
    const end = at + (child.textContent ?? "").length;
    if (at < to && from < end) copy.appendChild(cutOut(child, Math.max(from - at, 0), to - at));
    at = end;
  }
  return copy;
}

/**
 * Wraps each mapped range of the text under `root` (offsets in it) in one `<span class="pg-map">`,
 * whose `data-maps` lists the mappings it is in: a button, whose name is its text, but for blanks
 * alone. `root` holds text, the highlighter's spans of it, and the marks of `core/code-text.ts` in both:
 * a span that a range begins or ends in is cut in two. Where ranges overlap, each part with mappings of
 * its own is a button.
 */
export function wrapMappings(root: Element, ranges: readonly { from: number; to: number }[]): void {
  const cuts = [...new Set(ranges.flatMap((r) => [r.from, r.to]))].sort((a, b) => a - b);
  const drawn = document.createDocumentFragment();
  let into: Node = drawn;
  let key = "";
  let at = 0;
  for (const node of root.childNodes) {
    const start = at;
    const end = start + (node.textContent ?? "").length;
    for (const cut of [...cuts.filter((c) => c > start && c < end), end]) {
      const maps = ranges.flatMap((r, i) => (r.from <= at && at < r.to ? [i] : [])).join(" ");
      if (maps !== key) {
        key = maps;
        into = maps ? h("span", { class: "pg-map", "data-maps": maps }) : drawn;
        if (maps) drawn.appendChild(into);
      }
      into.appendChild(cutOut(node, at - start, cut - start));
      at = cut;
    }
  }
  for (const map of drawn.children)
    if (map.matches(".pg-map") && map.textContent?.trim()) {
      set(map, "role", "button");
      set(map, "tabindex", 0);
    }
  root.replaceChildren(drawn);
}

const view: ItemViewFactory = (host, first, ctx) => {
  addDefaultSheet(css);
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

  /** Sets the classes of the mapped ranges: hovered here or linked now, and marked. */
  function refresh(): void {
    const { linked, marked } = linkState(ctx.linker);
    const states = mappings().map(({ to }) => ({ linked: linked(to), marked: marked(to) }));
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

  /** Puts the text in, its mapped ranges wrapped. */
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
      void TAGS.load().then(
        (m) => {
          if (data !== now || !m.taggable(ctx, current)) return;
          m.wrapTags(code, tags ?? []);
          // A tag is a button itself, and none may stand in another: its range is worked through it.
          for (const span of code.querySelectorAll(".pg-map:has(.pg-tag)"))
            for (const name of ["role", "tabindex"]) span.removeAttribute(name);
          tagging ??= m.tagger(host, pre, ctx, () => current);
          tagging.drawn();
        },
        (error: unknown) =>
          console.error("the code of an output is shown without its tags:", error),
      );
  }

  async function highlight(now: Code): Promise<void> {
    const entry = await ctx.packages.language(now.language).catch(() => undefined);
    if (!entry) return;
    const highlighterOf = await HIGHLIGHT.load();
    const highlighter = await highlighterOf(entry);
    if (data === now) put(highlighter.spans(entry.grammar, now.text));
  }

  const mapsAt = (target: EventTarget | null): number[] => {
    const span = target instanceof Element ? target.closest<HTMLElement>(".pg-map") : null;
    return span ? (span.dataset["maps"] ?? "").split(" ").map(Number) : [];
  };
  /** The mappings under the pointer, else those with the focus: a press moves the page, and the text from under it. */
  const pointedAt = (target: EventTarget | null): number[] => {
    const maps = mapsAt(target);
    return maps.length > 0 ? maps : mapsAt(code.querySelector(":focus"));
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
    const maps = pointedAt(e.target);
    if (maps.join() !== here.join()) show(maps);
  });
  code.addEventListener("mouseleave", () => show(pointedAt(null)));
  code.addEventListener("focusin", (e) => show(mapsAt(e.target)));
  code.addEventListener("focusout", () => show([]));
  code.addEventListener("click", (e) => {
    const maps = mapsAt(e.target);
    if (maps.length > 0) show(maps, true);
  });
  code.addEventListener("keydown", (e) => {
    const maps = mapsAt(e.target);
    if ((e.key !== "Enter" && e.key !== " ") || maps.length === 0) return;
    // Space would scroll the page.
    e.preventDefault();
    show(maps, true);
  });

  return {
    update(item) {
      current = item;
      // Not on `pre`, which the page names where it has tags.
      set(code, "lang", item.lang);
      tagging?.translated();
      const now = item.data as Code;
      if (now !== data || linked !== !!ctx.linker || item.tags !== tags) {
        data = now;
        pre.classList.toggle("pg-mapped", mappings().length > 0);
        linked = !!ctx.linker;
        tags = item.tags;
        here = [];
        const text = document.createDocumentFragment();
        text.append(...codeText(now.text));
        put(text);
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
