// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An item the page cannot draw itself (`text/html`, or a package's own kind), drawn by its renderer
 * in a sandboxed frame (docs/plan.md D13, D126). The renderer comes from the package index, which hands
 * one out only through the registry's gate (`useRendererGate`, fail-closed): this view asks it and
 * never goes around it. A drawn page has more to it, and stays while its text changes
 * (`drawn-page.ts`, D202); another item gets a new frame. A frame is not moved once it is in the
 * page (a move by `insertBefore()` reloads it): the pane keeps the item's node in place or uses
 * `moveBefore()`.
 */
import { type Drawing, drawInFrame } from "../../kernel/index.ts";
import type { Item, Range } from "../../protocol/index.ts";
import { groundAt, h, set, setText } from "../dom.ts";
import { schemeAt, tokenAt, tokensOf } from "../tokens.ts";
import { type DrawnPage, drawPage } from "./drawn-page.ts";
import type { ItemCtx, ItemView, ItemViewFactory } from "./types.ts";

/** The kind of a web page: the framework draws it. */
const PAGE = "text/html";

/** What is linked and marked now, for the renderer (D53). */
const same = (a: readonly Range[], b: readonly Range[]) => JSON.stringify(a) === JSON.stringify(b);

const view: ItemViewFactory = (host, _first, ctx): ItemView => {
  const box = h("div", { class: "pg-item pg-item-custom", part: "item-custom" });
  host.replaceChildren(box);
  let drawing: Pick<Drawing, "close" | "links"> | undefined;
  /** The same, while it is a page. */
  let page: DrawnPage | undefined;
  let note: HTMLElement | undefined;
  let key:
    | {
        data: unknown;
        kind: string;
        text: string | undefined;
        language: string | undefined;
        words: string;
      }
    | undefined;
  let links: { linked: Range[]; marked: Range[] } = { linked: [], marked: [] };
  let destroyed = false;

  function close(): void {
    drawing?.close();
    drawing = page = undefined;
    note?.remove();
    note = undefined;
  }

  /** In place of a frame: the item's own `text` (D211), or without one what the page says of it. */
  function say(item: Item, words: string): void {
    note?.remove();
    note = item.text
      ? h("pre", { class: "pg-item-text", part: "item-text" })
      : h("p", { class: "pg-note-line pg-item-unknown" });
    setText(note, item.text || words);
    set(note, "lang", item.text ? item.lang : undefined);
    box.append(note);
  }

  async function open(item: Item, c: ItemCtx, mine: object): Promise<void> {
    const t = c.translator();
    // A frame that loaded a second document, or reported another policy, is gone (D105).
    const onRemoved = () => say(item, t("couldNotDraw", { message: item.kind }));
    if (item.kind === PAGE) {
      drawing = page = drawPage(box, String(item.data), c, onRemoved);
      drawing.links(links);
      return;
    }
    // The renderer's module, if the page has one for this kind. Foreign code's items reach no
    // package's renderer, whatever `renderers` says (D105, D109).
    const renderer = c.foreign
      ? undefined
      : await c.packages
          .language(c.language ?? "")
          .then(async (entry) => {
            const module = await c.packages.renderer(entry, item.kind);
            const { policy } = entry.manifest.renderers?.find((r) => r.kind === item.kind) ?? {};
            return module && { module, data: item.data, policy };
          })
          .catch(() => undefined);
    if (destroyed || key !== mine) return;
    if (!renderer) {
      say(item, c.translator()("needsRenderer", { kind: item.kind }));
      return;
    }
    // The kernel opens the frame once the package index gives its document (D88, D111).
    drawing = drawInFrame({
      container: box,
      packages: c.packages,
      renderer,
      title: c.title || t("outputsLabel"),
      // The frame's own words are in the view's language; a switch draws it again.
      texts: { couldNotDraw: t("couldNotDraw"), lang: t.lang, dir: t.dir },
      onRemoved,
      onAction: (id, args) => ctx.act?.(id, args),
      onLink: (ranges, scroll) => ctx.linker?.show(ranges ?? [], scroll),
      // The page's tokens where the item is shown, read as the frame connects.
      tokens: (names) => tokensOf(names, (name) => tokenAt(box, name)),
      look: () => ({ scheme: schemeAt(box), ground: groundAt(box) }),
    });
    drawing.links(links);
  }

  return {
    update(item) {
      const t = ctx.translator();
      const next = {
        data: item.data,
        kind: item.kind,
        text: item.text,
        language: ctx.language,
        words: `${t.lang}\0${t.dir}\0${ctx.title}`,
      };
      const other =
        key?.kind !== next.kind ||
        key.text !== next.text ||
        key.language !== next.language ||
        key.words !== next.words;
      if (page && !other) {
        if (key?.data !== next.data) page.show(String(next.data));
        key = next;
      } else if (other || key?.data !== next.data) {
        close();
        key = next;
        void open(item, ctx, next);
      }
      const now = {
        linked: [...(ctx.linker?.linked?.() ?? [])],
        marked: [...(ctx.linker?.marked?.() ?? [])],
      };
      if (!same(now.linked, links.linked) || !same(now.marked, links.marked)) {
        links = now;
        drawing?.links(links);
      }
    },
    destroy() {
      destroyed = true;
      close();
      box.remove();
    },
  };
};

export default view;
