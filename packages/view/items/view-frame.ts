// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An item the page cannot draw itself (`text/html`, or a package's own kind), drawn by its
 * renderer in a sandboxed frame (docs/plan.md D13, D126). The renderer comes from the catalogue,
 * which hands one out only through the registry's gate (`useRendererGate`, fail-closed): this
 * view asks it and never goes around it. A frame is not moved once it is in the page (a move by
 * `insertBefore()` reloads it): the pane keeps the item's node in place or uses `moveBefore()`.
 */
import { type Drawing, drawInFrame } from "../../kernel/index.ts";
import type { Range } from "../../protocol/index.ts";
import { h, setText } from "../dom.ts";
import { tokensAt } from "../tokens.ts";
import type { ItemCtx, ItemView, ItemViewFactory } from "./types.ts";

/** What is linked and marked now, for the renderer (D53). */
const same = (a: readonly Range[], b: readonly Range[]) => JSON.stringify(a) === JSON.stringify(b);

const view: ItemViewFactory = (host, _first, ctx): ItemView => {
  const box = h("div", { class: "pg-item pg-item-custom", part: "item-custom" });
  host.replaceChildren(box);
  let drawing: Drawing | undefined;
  let note: HTMLElement | undefined;
  let key: { data: unknown; kind: string; language: string | undefined; words: string } | undefined;
  let links: { linked: Range[]; marked: Range[] } = { linked: [], marked: [] };
  let destroyed = false;

  function close(): void {
    drawing?.close();
    drawing = undefined;
    note?.remove();
    note = undefined;
  }

  /** The item's text alternative: what the page says in place of a frame. */
  function say(text: string): void {
    note?.remove();
    note = h("p", { class: "pg-item-unknown" });
    setText(note, text);
    box.append(note);
  }

  async function open(
    item: { kind: string; data: unknown },
    c: ItemCtx,
    mine: object,
  ): Promise<void> {
    // The renderer's module, if the page has one for this kind (`text/html`'s is built in).
    // Foreign code's items reach no package's renderer, whatever `renderers` says (D105, D109).
    const module =
      item.kind === "text/html"
        ? ("built-in" as const)
        : c.foreign
          ? undefined
          : await c.catalog
              .language(c.language ?? "")
              .then((entry) => c.catalog.renderer(entry, item.kind))
              .catch(() => undefined);
    if (destroyed || key !== mine) return;
    if (!module) {
      say(c.translator("needsRenderer", { kind: item.kind }));
      return;
    }
    // The kernel opens the frame once the catalogue gives its document (D88, D111).
    const t = c.translator;
    drawing = drawInFrame({
      container: box,
      catalog: c.catalog,
      module,
      data: item.data,
      title: t("outputsLabel"),
      // The frame's own words are in the view's language; a switch draws it again.
      texts: { couldNotDraw: t("couldNotDraw"), lang: t.lang, dir: t.dir },
      // A frame that loaded a second document, or reported another policy, is gone (D105).
      onRemoved: () => say(t("couldNotDraw", { message: item.kind })),
      onAction: (id, args) => ctx.act?.(id, args),
      onLink: (ranges, scroll) => ctx.linker?.show(ranges ?? [], scroll),
      // The page's tokens where the item is shown, read as the frame connects.
      tokens: (names) => tokensAt(box, names),
    });
    drawing.links(links);
  }

  return {
    update(item) {
      const t = ctx.translator;
      const next = {
        data: item.data,
        kind: item.kind,
        language: ctx.language,
        words: `${t.lang}\0${t.dir}`,
      };
      if (
        !key ||
        key.data !== next.data ||
        key.kind !== next.kind ||
        key.language !== next.language ||
        key.words !== next.words
      ) {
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
